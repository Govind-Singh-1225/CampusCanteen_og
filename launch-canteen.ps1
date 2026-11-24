$ErrorActionPreference = 'Stop'
$url = 'http://localhost:8080/campus-canteen/'

function Test-Canteen([switch]$Database) {
    try {
        if ($Database) {
            $health = Invoke-RestMethod -Uri "${url}api/auth/health" -TimeoutSec 5
            return $health.database -eq 'ok'
        }
        $session = Invoke-RestMethod -Uri "${url}api/auth/session" -TimeoutSec 2
        return $null -ne $session -and $null -ne $session.PSObject.Properties['csrfToken']
    } catch {
        return $false
    }
}

try {
    $running = Test-Canteen
    if ($running -and (Test-Canteen -Database)) {
        Start-Process $url
        exit 0
    }
    if (!$running) {
        $listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
        if ($listeners.Port -contains 8080 -or $listeners.Port -contains 8005) {
            throw 'Tomcat cannot start because port 8080 or 8005 is already in use. Stop the previous server and try again.'
        }
    }

    Set-Location -LiteralPath $PSScriptRoot
    $tomcat = @(
        $env:CATALINA_HOME
        (Join-Path $env:LOCALAPPDATA 'UniDine/apache-tomcat-10.1.62')
        (Join-Path $PSScriptRoot 'tomcat')
        (Join-Path $env:TEMP 'campus-canteen-20261123/apache-tomcat-10.1.62')
    ) | Where-Object { $_ -and (Test-Path -LiteralPath (Join-Path $_ 'bin/bootstrap.jar')) -and
        (Test-Path -LiteralPath (Join-Path $_ 'conf/server.xml')) -and
        (Test-Path -LiteralPath (Join-Path $_ 'lib/catalina.jar')) } |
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
    if ($running -or !$env:CANTEEN_DB_PASSWORD) {
        if ($running) { Write-Host 'The running app cannot reach MySQL. Enter the current database password to restart it.' }
        $password = Read-Host "MySQL password for $env:CANTEEN_DB_USER" -AsSecureString
        if (!$password.Length) { throw 'Enter the MySQL password to start the app.' }
        $env:CANTEEN_DB_PASSWORD = [System.Net.NetworkCredential]::new('', $password).Password
    }

    $env:CATALINA_HOME = $tomcat
    $env:CATALINA_BASE = $tomcat
    $log = Join-Path $tomcat 'logs/campus-canteen-launch'
    $bootstrap = "`"$tomcat/bin/bootstrap.jar;$tomcat/bin/tomcat-juli.jar`""
    $arguments = @(
        "-Dcatalina.home=`"$tomcat`""
        "-Dcatalina.base=`"$tomcat`""
        "-Djava.io.tmpdir=`"$tomcat/temp`""
        '-classpath', $bootstrap
        'org.apache.catalina.startup.Bootstrap'
    )
    if ($running) {
        $stop = Start-Process -FilePath $java -ArgumentList ($arguments + 'stop') -WindowStyle Hidden -Wait -PassThru
        if ($stop.ExitCode -ne 0) { throw 'Could not stop the running Tomcat. Stop that instance before using this launcher.' }
        for ($attempt = 0; $attempt -lt 20 -and (Test-Canteen); $attempt++) {
            Start-Sleep -Milliseconds 500
        }
        if (Test-Canteen) { throw 'Tomcat is still running. Stop that instance and try again.' }
    }
    foreach ($directory in @('webapps', 'logs', 'temp', 'work')) {
        $null = New-Item -ItemType Directory -Path (Join-Path $tomcat $directory) -Force
    }
    Copy-Item -LiteralPath $war -Destination (Join-Path $tomcat 'webapps/campus-canteen.war') -Force
    $server = Start-Process -FilePath $java -ArgumentList ($arguments + 'start') -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput "$log.out.log" -RedirectStandardError "$log.err.log"
    Write-Host 'Starting Campus Canteen...'
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        if ($server.HasExited) { break }
        if (Test-Canteen) {
            if (Test-Canteen -Database) {
                Start-Process $url
                exit 0
            }
            Stop-Process -InputObject $server -ErrorAction SilentlyContinue
            if (Select-String -LiteralPath "$log.err.log" -SimpleMatch 'Access denied for user' -Quiet) {
                throw "MySQL rejected the password for $env:CANTEEN_DB_USER. Run the launcher again and enter that database account's current password."
            }
            throw "MySQL is unavailable. Check that it is running and that the campus_canteen database is set up. Details: $log.err.log"
        }
        Start-Sleep -Milliseconds 750
    }
    throw "Campus Canteen did not become ready. Check $log.err.log"
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
