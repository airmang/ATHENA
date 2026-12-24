// 첫 그림이 그려지기 전에 밝기를 정한다. 없으면 어둡게 쓰는 화면이 켤 때 한 번 하얗게 번쩍인다. 앱이 정한 밝기(themeSource)가 여기에 그대로 온다.
document.documentElement.dataset.mode = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
