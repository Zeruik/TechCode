// Fixed PowerShell code. No file, digest, object or user text on the command
// line. Prompts, document text, paths and COM error objects never come back.
export const wpsProbe=String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$WarningPreference='SilentlyContinue'
function Tell([string]$value){[Console]::WriteLine($value)}
function Verify-LocalPresentation {
  $owned=$false
  $doc=$app=$locked=$null
  $stage='unavailable'
  try {
    $principal=[Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
    if($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){return 'elevated'}
    $servers=@()
    $guid='{44720441-94BF-4940-926D-4F38FECF2A48}'
    foreach($view in 'Registry64','Registry32'){
      $root=[Microsoft.Win32.RegistryKey]::OpenBaseKey('ClassesRoot',$view)
      $mapping=$root.OpenSubKey('KWPP.Application\CLSID')
      if($mapping -and $mapping.GetValue('') -ine $guid){return 'untrusted'}
      $class=$root.OpenSubKey('CLSID\'+$guid)
      if(!$class){continue}
      if($class.OpenSubKey('InprocServer32') -or $class.OpenSubKey('TreatAs') -or $class.OpenSubKey('LocalServer')){return 'untrusted'}
      $key=$class.OpenSubKey('LocalServer32')
      if(!$key){continue}
      $command=$key.GetValue('')
      if($command -notmatch '^\s*"([a-z]:\\[^"]+\\wps\.exe)"\s+/prometheus\s+/wpp\s+/Automation\s*$'){return 'untrusted'}
      $file=$matches[1]
      $other=$key.GetValue('ServerExecutable')
      if($other -and $other -ine $file){return 'untrusted'}
      if([IO.DriveInfo]::new($file.Substring(0,3)).DriveType -ne 'Fixed'){return 'untrusted'}
      $servers+=$file
    }
    if(!$servers.Count){return 'unavailable'}
    $stage='untrusted'
    if(@($servers|Select-Object -Unique).Count -ne 1){return $stage}
    $signature=Get-AuthenticodeSignature -LiteralPath $servers[0]
    if($signature.Status -ne 'Valid' -or $signature.SignerCertificate.GetNameInfo('SimpleName',$false) -ne 'Zhuhai Kingsoft Office Software Co., Ltd.'){return $stage}
    $type=[Type]::GetTypeFromCLSID([guid]$guid)
    if(!$type){return 'unavailable'}
    Tell 'ready'
    $line=[Console]::ReadLine()
    if(!$line){return 'interrupted'}
    $request=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line))|ConvertFrom-Json
    $path=$request.file
    $stage='changed'
    if($path -notmatch '^[a-z]:\\[^:]+\.pptx$' -or [IO.DriveInfo]::new($path.Substring(0,3)).DriveType -ne 'Fixed'){return $stage}
    $locked=[IO.File]::Open($path,'Open','Read','Read')
    $hash=[Security.Cryptography.SHA256]::Create()
    $actual=[BitConverter]::ToString($hash.ComputeHash($locked)).Replace('-','')
    if($actual -ine $request.sha256){return $stage}
    $stage='busy'
    $previous=@(Get-Process -Name 'wps','wpp' -ErrorAction SilentlyContinue|ForEach-Object{$_.Id})
    $t0=[datetime]::UtcNow.AddSeconds(-1)
    $app=[Activator]::CreateInstance($type)
    if($app.Presentations.Count -ne 0 -or [int]$app.Visible -ne 0){return $stage}
    # No user window or document enumeration. Only a newly launched,
    # signed private presentation automation process is eligible.
    $new=@(Get-Process -Name 'wps' -ErrorAction SilentlyContinue|Where-Object{
      $_.Id -notin $previous -and $_.StartTime.ToUniversalTime() -ge $t0 -and $_.Path -ieq $servers[0]
    }|ForEach-Object{$_.Id})
    if(!$new.Count -or $new.Count -gt 4){return $stage}
    $query=($new|ForEach-Object{"ProcessId=$_"}) -join ' OR '
    $instances=@(Get-CimInstance Win32_Process -Filter "Name='wps.exe' AND ($query)"|Where-Object{
      $_.ProcessId -notin $previous -and $_.CreationDate.ToUniversalTime() -ge $t0 -and
      $_.ExecutablePath -ieq $servers[0] -and $_.CommandLine -match '\s/Automation\b' -and
      $_.CommandLine -match '\s-Embedding\b' -and $_.CommandLine -match '\s/wpp\b' -and
      $_.CommandLine -notmatch '\s/prometheus\b'
    })
    if($instances.Length -ne 1){return $stage}
    $proc=Get-Process -Id $instances[0].ProcessId
    if($proc.MainWindowHandle -ne 0 -or $proc.SessionId -ne (Get-Process -Id $PID).SessionId){return $stage}
    $owned=$true
    Tell 'started'
    if([Console]::ReadLine() -cne 'open'){return 'interrupted'}
    if($app.Presentations.Count -ne 0 -or [int]$app.Visible -ne 0){return $stage}
    $proc.Refresh()
    if($proc.HasExited -or $proc.MainWindowHandle -ne 0){return $stage}
    $stage='unreadable'
    $doc=$app.Presentations.Open($path,-1,0,0)
    if(!$doc -or $app.Presentations.Count -ne 1 -or $doc.FullName -ine $path -or ![bool]$doc.ReadOnly){return 'wrongTarget'}
    Tell 'opened'
    $stage='mismatch'
    if($doc.Slides.Count -ne $request.total){return $stage}
    $slide=$doc.Slides.Item([int]$request.page)
    if($slide.SlideID -ne $request.slide){return $stage}
    $object=$null
    for($i=1;$i -le $slide.Shapes.Count;$i++){
      $candidate=$slide.Shapes.Item($i)
      if($candidate.Id -eq $request.shape){
        if($object){return $stage}
        $object=$candidate
      }
    }
    if(!$object){return $stage}
    if($request.kind -eq 'text'){
      $value=$object.TextFrame.TextRange.Text
      if($null -eq $value){return $stage}
      $string=[Text.Encoding]::UTF8.GetBytes([string]$value)
      if([BitConverter]::ToString($hash.ComputeHash($string)).Replace('-','') -ine $request.textDigest){return $stage}
    }elseif($request.kind -eq 'picture'){
      # WPS exposes points, not EMUs. Allow less than 0.01 mm for rounding.
      if($object.Type -ne 13){return $stage}
      foreach($attr in 'Left','Top','Width','Height'){
        if([Math]::Abs([double]$object.$attr*12700.0-[double]$request.$attr) -gt 350){return $stage}
      }
    }else{return $stage}
    $locked.Position=0
    if([BitConverter]::ToString($hash.ComputeHash($locked)).Replace('-','') -ine $request.sha256){return 'changed'}
    if($doc.FullName -ine $path -or $app.Presentations.Count -ne 1){return 'wrongTarget'}
    return 'verified'
  }catch{return $stage}
  finally{
    if($owned -and $doc){try{if($doc.FullName -ieq $path -and [bool]$doc.ReadOnly -and [int]$app.Visible -eq 0){$doc.Close()|Out-Null}}catch{}}
    if($owned -and $app){try{if(!$app.Presentations.Count -and [int]$app.Visible -eq 0){$app.Quit()|Out-Null}}catch{}}
    if($locked){$locked.Dispose()}
    if($hash){$hash.Dispose()}
  }
}
$result=Verify-LocalPresentation
Tell $result
`
