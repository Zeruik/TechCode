// The package ID stays "techcode" so dpkg upgrades an existing installation.
export const desktops=[
  {id:'uos',name:'UOS Desktop V20',suffix:'UOS-desktop-x64.deb'},
  {id:'kylin',name:'Kylin Desktop V10 SP1',suffix:'Kylin-desktop-x64.deb'}
]
export const desktopName=(version,desktop)=>'TechCode-'+version+'-'+desktop.suffix
