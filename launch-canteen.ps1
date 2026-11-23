$ErrorActionPreference = 'Stop'
$url = 'http://localhost:8080/campus-canteen/'

function Test-Canteen {
    try {
        $session = Invoke-RestMethod -Uri "${url}api/auth/session" -TimeoutSec 2
        return $null -ne $session -and $null -ne $session.PSObject.Properties['csrfToken']
    } catch {
        return $false
    }
}

try {
    if (Test-Canteen) {
        Start-Process $url
        exit 0
    }

    Set-Location -LiteralPath $PSScriptRoot
    $tomcat = @(
        $env:CATALINA_HOME
        (Join-Path $PSScriptRoot 'tomcat')
        (Join-Path $env:TEMP 'campus-canteen-20261123/apache-tomcat-10.1.62')
    ) | Where-Object { $_ -and (Test-Path -LiteralPath (Join-Path $_ 'bin/bootstrap.jar')) } |
        Select-Object -First 1
    if (!$tomcat) {
        throw 'Tomcat 10.1 was not found. Set CATALINA_HOME to your extracted Tomcat folder.'
    }

    if (!$env:JAVA_HOME) {
        $knownJdk = 'C:/Program Files/Java/jdk-26.0.1'
        if (Test-Path -LiteralPath (Join-Path $knownJdk 'bin/java.exe')) {
            $env:JAVA_HOME = $knownJdk
        }
    }
    $java = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin/java.exe' } else { (Get-Command java.exe).Source }
    if (!(Test-Path -LiteralPath $java)) { throw 'Set JAVA_HOME to your JDK installation folder.' }

    $war = Join-Path $PSScriptRoot 'target/campus-canteen.war'
    if (!(Test-Path -LiteralPath $war)) {
        & mvn.cmd package
        if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $war)) {
            throw 'Maven could not build the app. Check the build output above.'
        }
    }
    if (!$env:CANTEEN_DB_URL) { $env:CANTEEN_DB_URL = 'jdbc:mysql://localhost:3306/campus_canteen' }
    if (!$env:CANTEEN_DB_USER) { $env:CANTEEN_DB_USER = 'canteen_app' }
    if (!$env:CANTEEN_DB_PASSWORD) {
        $password = Read-Host "MySQL password for $env:CANTEEN_DB_USER" -AsSecureString
        if (!$password.Length) { throw 'Enter the MySQL password to start the app.' }
        $env:CANTEEN_DB_PASSWORD = [System.Net.NetworkCredential]::new('', $password).Password
    }

    $env:CATALINA_HOME = $tomcat
    $env:CATALINA_BASE = $tomcat
    Copy-Item -LiteralPath $war -Destination (Join-Path $tomcat 'webapps/campus-canteen.war') -Force
    $log = Join-Path $tomcat 'logs/campus-canteen-launch'
    $bootstrap = "`"$tomcat/bin/bootstrap.jar;$tomcat/bin/tomcat-juli.jar`""
    $arguments = @(
        "-Dcatalina.home=`"$tomcat`""
        "-Dcatalina.base=`"$tomcat`""
        "-Djava.io.tmpdir=`"$tomcat/temp`""
        '-classpath', $bootstrap
        'org.apache.catalina.startup.Bootstrap', 'start'
    )
    $server = Start-Process -FilePath $java -ArgumentList $arguments -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput "$log.out.log" -RedirectStandardError "$log.err.log"
    Write-Host 'Starting Campus Canteen...'
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        if ($server.HasExited) { break }
        if (Test-Canteen) {
            Start-Process $url
            exit 0
        }
        Start-Sleep -Milliseconds 750
    }
    throw "Campus Canteen did not become ready. Check $log.err.log"
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
