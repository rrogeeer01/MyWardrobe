param(
    [int]$Port = 0,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $RootDir) { $RootDir = (Get-Location).Path }
$RootFull = [System.IO.Path]::GetFullPath($RootDir)
$DataDir = Join-Path $RootFull 'data'
$ImagesDir = Join-Path $DataDir 'images'
$WardrobeFile = Join-Path $DataDir 'wardrobe.json'
$EnvFile = Join-Path $RootFull '.env'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$MaxBodyBytes = 20 * 1024 * 1024

if (-not (Test-Path $DataDir)) { New-Item -ItemType Directory -Path $DataDir -Force | Out-Null }
if (-not (Test-Path $ImagesDir)) { New-Item -ItemType Directory -Path $ImagesDir -Force | Out-Null }

# Load optional .env file
$EnvVars = @{}
if (Test-Path $EnvFile) {
    $lines = [System.IO.File]::ReadAllLines($EnvFile, [System.Text.Encoding]::UTF8)
    foreach ($line in $lines) {
        $trimmed = $line.Trim()
        if (-not $trimmed -or $trimmed.StartsWith('#')) { continue }
        $eqIdx = $trimmed.IndexOf('=')
        if ($eqIdx -lt 1) { continue }
        $k = $trimmed.Substring(0, $eqIdx).Trim()
        $v = $trimmed.Substring($eqIdx + 1).Trim()
        if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
            if ($v.Length -ge 2) { $v = $v.Substring(1, $v.Length - 2) }
        }
        $EnvVars[$k] = $v
    }
}

if ($Port -le 0) {
    if ($EnvVars.ContainsKey('PORT') -and ($EnvVars['PORT'] -as [int]) -gt 0) {
        $Port = [int]$EnvVars['PORT']
    } else {
        $Port = 8765
    }
}

$OpenAIKeyEnv = if ($EnvVars.ContainsKey('OPENAI_API_KEY')) { $EnvVars['OPENAI_API_KEY'] } else { '' }
$GeminiKeyEnv = if ($EnvVars.ContainsKey('GEMINI_API_KEY')) { $EnvVars['GEMINI_API_KEY'] } else { '' }

function Get-StatusReason {
    param([int]$Code)
    switch ($Code) {
        200 { return 'OK' }
        204 { return 'No Content' }
        400 { return 'Bad Request' }
        403 { return 'Forbidden' }
        404 { return 'Not Found' }
        405 { return 'Method Not Allowed' }
        413 { return 'Payload Too Large' }
        default { return 'Internal Server Error' }
    }
}

function Send-HttpBytes {
    param(
        [System.Net.Sockets.NetworkStream]$Stream,
        [int]$StatusCode,
        [string]$ContentType,
        [byte[]]$Bytes
    )
    if ($null -eq $Bytes) { $Bytes = [byte[]]@() }
    $reason = Get-StatusReason $StatusCode
    $headerText = @(
        "HTTP/1.1 $StatusCode $reason",
        "Content-Type: $ContentType",
        "Content-Length: $($Bytes.Length)",
        "Access-Control-Allow-Origin: *",
        "Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS",
        "Access-Control-Allow-Headers: Content-Type, X-Api-Key",
        "Cache-Control: no-store",
        "Connection: close",
        "",
        ""
    ) -join "`r`n"
    $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($headerText)
    $Stream.Write($headerBytes, 0, $headerBytes.Length)
    if ($Bytes.Length -gt 0) {
        $Stream.Write($Bytes, 0, $Bytes.Length)
    }
    $Stream.Flush()
}

function Send-JsonResponse {
    param(
        [System.Net.Sockets.NetworkStream]$Stream,
        [int]$StatusCode,
        [string]$JsonText
    )
    $bytes = $Utf8NoBom.GetBytes($JsonText)
    Send-HttpBytes -Stream $Stream -StatusCode $StatusCode -ContentType 'application/json; charset=utf-8' -Bytes $bytes
}

function Send-JsonObject {
    param(
        [System.Net.Sockets.NetworkStream]$Stream,
        [int]$StatusCode,
        [object]$Data
    )
    $json = $Data | ConvertTo-Json -Depth 10 -Compress
    Send-JsonResponse -Stream $Stream -StatusCode $StatusCode -JsonText $json
}

function Get-MimeType {
    param([string]$FilePath)
    $ext = [System.IO.Path]::GetExtension($FilePath).ToLowerInvariant()
    switch ($ext) {
        '.html' { return 'text/html; charset=utf-8' }
        '.css'  { return 'text/css; charset=utf-8' }
        '.js'   { return 'application/javascript; charset=utf-8' }
        '.json' { return 'application/json; charset=utf-8' }
        '.svg'  { return 'image/svg+xml; charset=utf-8' }
        '.png'  { return 'image/png' }
        '.jpg'  { return 'image/jpeg' }
        '.jpeg' { return 'image/jpeg' }
        '.webp' { return 'image/webp' }
        '.ico'  { return 'image/x-icon' }
        '.txt'  { return 'text/plain; charset=utf-8' }
        default { return 'application/octet-stream' }
    }
}

function Invoke-UpstreamJsonPost {
    param(
        [string]$Url,
        [string]$BodyJson,
        [hashtable]$Headers
    )
    $req = [System.Net.HttpWebRequest]::Create($Url)
    $req.Method = 'POST'
    $req.ContentType = 'application/json; charset=utf-8'
    $req.Timeout = 90000
    foreach ($key in $Headers.Keys) {
        $req.Headers.Add($key, $Headers[$key])
    }
    $bodyBytes = $Utf8NoBom.GetBytes($BodyJson)
    $req.ContentLength = $bodyBytes.Length
    $reqStream = $req.GetRequestStream()
    try {
        $reqStream.Write($bodyBytes, 0, $bodyBytes.Length)
    } finally {
        $reqStream.Dispose()
    }

    try {
        $resp = [System.Net.HttpWebResponse]$req.GetResponse()
        try {
            $sr = New-Object System.IO.StreamReader($resp.GetResponseStream(), [System.Text.Encoding]::UTF8)
            try {
                return @{
                    StatusCode = [int]$resp.StatusCode
                    Body = $sr.ReadToEnd()
                }
            } finally {
                $sr.Dispose()
            }
        } finally {
            $resp.Dispose()
        }
    } catch [System.Net.WebException] {
        $errResp = $_.Exception.Response
        if ($null -ne $errResp) {
            try {
                $httpErr = [System.Net.HttpWebResponse]$errResp
                $sr = New-Object System.IO.StreamReader($httpErr.GetResponseStream(), [System.Text.Encoding]::UTF8)
                try {
                    return @{
                        StatusCode = [int]$httpErr.StatusCode
                        Body = $sr.ReadToEnd()
                    }
                } finally {
                    $sr.Dispose()
                }
            } finally {
                $errResp.Dispose()
            }
        }
        throw
    }
}

function Find-HeaderEnd {
    param([byte[]]$Buf, [int]$Len)
    for ($i = 0; $i -le $Len - 4; $i++) {
        if ($Buf[$i] -eq 13 -and $Buf[$i + 1] -eq 10 -and $Buf[$i + 2] -eq 13 -and $Buf[$i + 3] -eq 10) {
            return $i
        }
    }
    return -1
}

function Read-HttpRequest {
    param([System.Net.Sockets.NetworkStream]$Stream)
    $ms = New-Object System.IO.MemoryStream
    $chunk = New-Object byte[] 8192
    $headerEnd = -1

    while ($headerEnd -lt 0) {
        $read = $Stream.Read($chunk, 0, $chunk.Length)
        if ($read -le 0) { break }
        $ms.Write($chunk, 0, $read)
        $headerEnd = Find-HeaderEnd -Buf $ms.GetBuffer() -Len ([int]$ms.Length)
        if ($ms.Length -gt 65536 -and $headerEnd -lt 0) {
            throw 'Capçaleres HTTP massa grans'
        }
    }

    if ($headerEnd -lt 0) {
        $ms.Dispose()
        return $null
    }

    $allBuf = $ms.GetBuffer()
    $totalBuffered = [int]$ms.Length
    $headerText = [System.Text.Encoding]::ASCII.GetString($allBuf, 0, $headerEnd)
    $headerLines = $headerText -split "`r`n"
    if ($headerLines.Count -lt 1) {
        $ms.Dispose()
        return $null
    }

    $reqLineParts = $headerLines[0].Split(' ')
    if ($reqLineParts.Count -lt 2) {
        $ms.Dispose()
        return $null
    }

    $method = $reqLineParts[0].ToUpperInvariant()
    $rawTarget = $reqLineParts[1]
    $qIdx = $rawTarget.IndexOf('?')
    if ($qIdx -ge 0) { $rawTarget = $rawTarget.Substring(0, $qIdx) }
    $rawPath = [System.Uri]::UnescapeDataString($rawTarget)

    $headers = @{}
    for ($i = 1; $i -lt $headerLines.Count; $i++) {
        $hl = $headerLines[$i]
        $cIdx = $hl.IndexOf(':')
        if ($cIdx -gt 0) {
            $hk = $hl.Substring(0, $cIdx).Trim().ToLowerInvariant()
            $hv = $hl.Substring($cIdx + 1).Trim()
            $headers[$hk] = $hv
        }
    }

    $contentLength = 0
    if ($headers.ContainsKey('content-length')) {
        [void][int]::TryParse($headers['content-length'], [ref]$contentLength)
    }
    if ($contentLength -lt 0) { $contentLength = 0 }
    if ($contentLength -gt $MaxBodyBytes) {
        $ms.Dispose()
        return @{ TooLarge = $true }
    }

    if ($headers.ContainsKey('expect') -and $headers['expect'].ToLowerInvariant().Contains('100-continue')) {
        $contBytes = [System.Text.Encoding]::ASCII.GetBytes("HTTP/1.1 100 Continue`r`n`r`n")
        $Stream.Write($contBytes, 0, $contBytes.Length)
        $Stream.Flush()
    }

    $bodyStart = $headerEnd + 4
    $alreadyBody = $totalBuffered - $bodyStart
    while ($alreadyBody -lt $contentLength) {
        $need = [Math]::Min($chunk.Length, $contentLength - $alreadyBody)
        $read = $Stream.Read($chunk, 0, $need)
        if ($read -le 0) { break }
        $ms.Write($chunk, 0, $read)
        $alreadyBody += $read
    }

    $bodyText = ''
    if ($contentLength -gt 0 -and ($ms.Length -ge ($bodyStart + $contentLength))) {
        $bodyText = [System.Text.Encoding]::UTF8.GetString($ms.GetBuffer(), $bodyStart, $contentLength)
    } elseif ($alreadyBody -gt 0 -and $contentLength -gt 0) {
        $bodyText = [System.Text.Encoding]::UTF8.GetString($ms.GetBuffer(), $bodyStart, [Math]::Min($alreadyBody, $contentLength))
    }

    $ms.Dispose()
    return @{
        TooLarge = $false
        Method = $method
        Path = $rawPath
        Headers = $headers
        BodyText = $bodyText
    }
}

$BaseUrl = "http://127.0.0.1:$Port/"
$Listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)

try {
    $Listener.Start()
} catch {
    Write-Host "No s'ha pogut iniciar el servidor a $BaseUrl : $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "  ================================================" -ForegroundColor DarkYellow
Write-Host "    MyWardrobe actiu a $BaseUrl" -ForegroundColor Green
Write-Host "    Emmagatzematge local: $DataDir" -ForegroundColor Gray
Write-Host "    Prem Ctrl+C per aturar el servidor." -ForegroundColor Gray
Write-Host "  ================================================" -ForegroundColor DarkYellow
Write-Host ""

if (-not $NoBrowser) {
    try {
        Start-Process $BaseUrl | Out-Null
    } catch {}
}

try {
    while ($true) {
        if (-not $Listener.Pending()) {
            Start-Sleep -Milliseconds 15
            continue
        }

        $client = $Listener.AcceptTcpClient()
        $client.ReceiveTimeout = 30000
        $client.SendTimeout = 30000

        try {
            $stream = $client.GetStream()
            $req = Read-HttpRequest -Stream $stream
            if ($null -eq $req) { continue }
            if ($req.TooLarge) {
                Send-JsonObject -Stream $stream -StatusCode 413 -Data @{ ok = $false; error = 'Petició massa gran (màx 20 MB)' }
                continue
            }

            $method = $req.Method
            $rawPath = $req.Path
            $headers = $req.Headers
            $bodyText = $req.BodyText

            if ($method -eq 'OPTIONS') {
                Send-HttpBytes -Stream $stream -StatusCode 204 -ContentType 'text/plain; charset=utf-8' -Bytes $null
                continue
            }

            if ($rawPath -eq '/api/health' -and $method -eq 'GET') {
                Send-JsonObject -Stream $stream -StatusCode 200 -Data @{
                    ok = $true
                    storage = 'local-files'
                    hasEnvOpenAI = [bool](-not [string]::IsNullOrWhiteSpace($OpenAIKeyEnv))
                    hasEnvGemini = [bool](-not [string]::IsNullOrWhiteSpace($GeminiKeyEnv))
                    port = $Port
                }
                continue
            }

            if ($rawPath -eq '/api/wardrobe' -and $method -eq 'GET') {
                if (Test-Path $WardrobeFile) {
                    $jsonText = [System.IO.File]::ReadAllText($WardrobeFile, [System.Text.Encoding]::UTF8)
                    if ([string]::IsNullOrWhiteSpace($jsonText)) {
                        $jsonText = '{"items":[],"outfits":[],"version":1}'
                    }
                    Send-JsonResponse -Stream $stream -StatusCode 200 -JsonText $jsonText
                } else {
                    Send-JsonResponse -Stream $stream -StatusCode 200 -JsonText '{"items":[],"outfits":[],"version":1}'
                }
                continue
            }

            if ($rawPath -eq '/api/wardrobe' -and $method -eq 'POST') {
                try {
                    $null = $bodyText | ConvertFrom-Json
                } catch {
                    Send-JsonObject -Stream $stream -StatusCode 400 -Data @{ ok = $false; error = 'JSON invalid' }
                    continue
                }
                [System.IO.File]::WriteAllText($WardrobeFile, $bodyText, $Utf8NoBom)
                Send-JsonObject -Stream $stream -StatusCode 200 -Data @{ ok = $true }
                continue
            }

            if ($rawPath -eq '/api/images' -and $method -eq 'POST') {
                try {
                    $payload = $bodyText | ConvertFrom-Json
                } catch {
                    Send-JsonObject -Stream $stream -StatusCode 400 -Data @{ ok = $false; error = 'JSON invalid' }
                    continue
                }
                $imgId = [string]$payload.id
                $dataUrl = [string]$payload.dataUrl
                if ($imgId -notmatch '^[a-zA-Z0-9_-]{4,64}$') {
                    Send-JsonObject -Stream $stream -StatusCode 400 -Data @{ ok = $false; error = 'ID d''imatge invalid' }
                    continue
                }
                if ($dataUrl -notmatch '^data:image/(png|jpeg|jpg|webp);base64,(.+)$') {
                    Send-JsonObject -Stream $stream -StatusCode 400 -Data @{ ok = $false; error = 'Format DataURL invalid' }
                    continue
                }
                $ext = $Matches[1].ToLowerInvariant()
                if ($ext -eq 'jpeg') { $ext = 'jpg' }
                $b64 = $Matches[2]
                $imgBytes = [System.Convert]::FromBase64String($b64)

                foreach ($oldExt in @('png', 'jpg', 'webp')) {
                    $oldPath = Join-Path $ImagesDir "$imgId.$oldExt"
                    if (Test-Path $oldPath) { Remove-Item -Path $oldPath -Force -ErrorAction SilentlyContinue }
                }

                $fileName = "$imgId.$ext"
                $destPath = Join-Path $ImagesDir $fileName
                [System.IO.File]::WriteAllBytes($destPath, $imgBytes)
                Send-JsonObject -Stream $stream -StatusCode 200 -Data @{
                    ok = $true
                    url = "/data/images/$fileName"
                    fileName = $fileName
                }
                continue
            }

            if ($rawPath.StartsWith('/data/images/') -and $method -eq 'GET') {
                $fileName = $rawPath.Substring('/data/images/'.Length)
                if ($fileName -notmatch '^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$') {
                    Send-JsonObject -Stream $stream -StatusCode 400 -Data @{ ok = $false; error = 'Nom de fitxer invalid' }
                    continue
                }
                $imgPath = Join-Path $ImagesDir $fileName
                if (-not (Test-Path $imgPath)) {
                    Send-JsonObject -Stream $stream -StatusCode 404 -Data @{ ok = $false; error = 'Imatge no trobada' }
                    continue
                }
                $bytes = [System.IO.File]::ReadAllBytes($imgPath)
                Send-HttpBytes -Stream $stream -StatusCode 200 -ContentType (Get-MimeType $imgPath) -Bytes $bytes
                continue
            }

            if ($rawPath.StartsWith('/api/images/') -and $method -eq 'DELETE') {
                $fileName = $rawPath.Substring('/api/images/'.Length)
                if ($fileName -notmatch '^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$') {
                    Send-JsonObject -Stream $stream -StatusCode 400 -Data @{ ok = $false; error = 'Nom de fitxer invalid' }
                    continue
                }
                $imgPath = Join-Path $ImagesDir $fileName
                if (Test-Path $imgPath) {
                    Remove-Item -Path $imgPath -Force
                }
                Send-JsonObject -Stream $stream -StatusCode 200 -Data @{ ok = $true }
                continue
            }

            if ($rawPath -eq '/api/ai/openai' -and $method -eq 'POST') {
                $apiKey = if ($headers.ContainsKey('x-api-key')) { $headers['x-api-key'] } else { '' }
                if ([string]::IsNullOrWhiteSpace($apiKey)) { $apiKey = $OpenAIKeyEnv }
                if ([string]::IsNullOrWhiteSpace($apiKey)) {
                    Send-JsonObject -Stream $stream -StatusCode 400 -Data @{ error = @{ message = 'Falta la clau API d''OpenAI.' } }
                    continue
                }
                $upstream = Invoke-UpstreamJsonPost -Url 'https://api.openai.com/v1/chat/completions' -BodyJson $bodyText -Headers @{
                    'Authorization' = "Bearer $apiKey"
                }
                Send-JsonResponse -Stream $stream -StatusCode $upstream.StatusCode -JsonText $upstream.Body
                continue
            }

            if ($rawPath -eq '/api/ai/openai-image' -and $method -eq 'POST') {
                $apiKey = if ($headers.ContainsKey('x-api-key')) { $headers['x-api-key'] } else { '' }
                if ([string]::IsNullOrWhiteSpace($apiKey)) { $apiKey = $OpenAIKeyEnv }
                if ([string]::IsNullOrWhiteSpace($apiKey)) {
                    Send-JsonObject -Stream $stream -StatusCode 400 -Data @{ error = @{ message = 'Falta la clau API d''OpenAI.' } }
                    continue
                }
                $upstream = Invoke-UpstreamJsonPost -Url 'https://api.openai.com/v1/images/generations' -BodyJson $bodyText -Headers @{
                    'Authorization' = "Bearer $apiKey"
                }
                Send-JsonResponse -Stream $stream -StatusCode $upstream.StatusCode -JsonText $upstream.Body
                continue
            }

            if ($rawPath -eq '/api/ai/gemini' -and $method -eq 'POST') {
                $apiKey = if ($headers.ContainsKey('x-api-key')) { $headers['x-api-key'] } else { '' }
                if ([string]::IsNullOrWhiteSpace($apiKey)) { $apiKey = $GeminiKeyEnv }
                if ([string]::IsNullOrWhiteSpace($apiKey)) {
                    Send-JsonObject -Stream $stream -StatusCode 400 -Data @{ error = @{ message = 'Falta la clau API de Gemini.' } }
                    continue
                }
                try {
                    $parsed = $bodyText | ConvertFrom-Json
                } catch {
                    Send-JsonObject -Stream $stream -StatusCode 400 -Data @{ error = @{ message = 'JSON invalid' } }
                    continue
                }
                $model = if ($parsed.model) { [string]$parsed.model } elseif ($EnvVars.ContainsKey('GEMINI_MODEL') -and $EnvVars['GEMINI_MODEL']) { $EnvVars['GEMINI_MODEL'] } else { 'gemini-2.5-flash' }
                if ($model -notmatch '^[a-zA-Z0-9._-]+$') {
                    Send-JsonObject -Stream $stream -StatusCode 400 -Data @{ error = @{ message = 'Model invalid' } }
                    continue
                }
                $forwardPayload = @{
                    contents = $parsed.contents
                }
                if ($null -ne $parsed.generationConfig) {
                    $forwardPayload.generationConfig = $parsed.generationConfig
                }
                $forwardJson = $forwardPayload | ConvertTo-Json -Depth 20 -Compress
                $geminiUrl = "https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=$apiKey"
                $upstream = Invoke-UpstreamJsonPost -Url $geminiUrl -BodyJson $forwardJson -Headers @{}
                Send-JsonResponse -Stream $stream -StatusCode $upstream.StatusCode -JsonText $upstream.Body
                continue
            }

            if ($rawPath -eq '/api/ai/gemini-image' -and $method -eq 'POST') {
                $apiKey = if ($headers.ContainsKey('x-api-key')) { $headers['x-api-key'] } else { '' }
                if ([string]::IsNullOrWhiteSpace($apiKey)) { $apiKey = $GeminiKeyEnv }
                if ([string]::IsNullOrWhiteSpace($apiKey)) {
                    Send-JsonObject -Stream $stream -StatusCode 400 -Data @{ error = @{ message = 'Falta la clau API de Gemini.' } }
                    continue
                }
                $upstream = Invoke-UpstreamJsonPost -Url 'https://generativelanguage.googleapis.com/v1beta/interactions' -BodyJson $bodyText -Headers @{
                    'x-goog-api-key' = $apiKey
                    'Api-Revision' = '2026-05-20'
                }
                Send-JsonResponse -Stream $stream -StatusCode $upstream.StatusCode -JsonText $upstream.Body
                continue
            }

            if ($method -eq 'GET') {
                $rel = if ($rawPath -eq '/' -or [string]::IsNullOrEmpty($rawPath)) { 'index.html' } else { $rawPath.TrimStart('/') }
                $rel = $rel -replace '/', '\'
                if ($rel.Contains('..') -or $rel.StartsWith('.env') -or $rel.StartsWith('data\') -or $rel.StartsWith('.git')) {
                    Send-JsonObject -Stream $stream -StatusCode 403 -Data @{ ok = $false; error = 'Accés prohibit' }
                    continue
                }
                $candidate = [System.IO.Path]::GetFullPath((Join-Path $RootFull $rel))
                if (-not $candidate.StartsWith($RootFull, [System.StringComparison]::OrdinalIgnoreCase)) {
                    Send-JsonObject -Stream $stream -StatusCode 403 -Data @{ ok = $false; error = 'Accés prohibit' }
                    continue
                }
                if ((Test-Path $candidate) -and -not (Get-Item $candidate).PSIsContainer) {
                    $bytes = [System.IO.File]::ReadAllBytes($candidate)
                    Send-HttpBytes -Stream $stream -StatusCode 200 -ContentType (Get-MimeType $candidate) -Bytes $bytes
                } else {
                    Send-JsonObject -Stream $stream -StatusCode 404 -Data @{ ok = $false; error = 'No trobat' }
                }
                continue
            }

            Send-JsonObject -Stream $stream -StatusCode 405 -Data @{ ok = $false; error = 'Mètode no permès' }
        } catch {
            try {
                if ($null -ne $stream) {
                    Send-JsonObject -Stream $stream -StatusCode 500 -Data @{ ok = $false; error = $_.Exception.Message }
                }
            } catch {}
        } finally {
            try { $client.Close() } catch {}
        }
    }
} finally {
    $Listener.Stop()
}
