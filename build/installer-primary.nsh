; Allow the other office computers to reach the APULE Server (TCP 4100) and find it (mDNS, UDP 5353).
; The server itself refuses connections that do not come from a private (LAN) address.
!macro customInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="APULE Server"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="APULE Server" dir=in action=allow protocol=TCP localport=4100 profile=any remoteip=localsubnet'
  nsExec::Exec 'netsh advfirewall firewall add rule name="APULE Server" dir=in action=allow protocol=UDP localport=5353 profile=any remoteip=localsubnet'
!macroend

!macro customUnInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="APULE Server"'
!macroend
