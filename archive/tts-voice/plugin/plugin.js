// 语音参数插件（action=settings，hooks=[]）：只声明设置项，不含任何脚本逻辑。
//
// 【为什么这个文件存在却只有注释】宿主 MengPackage 对 type=script 的包强制要求
// plugin.js 非空，否则安装报 "missing plugin.js"。而本插件声明 hooks=[]，
// 管线不会调用 transform，action 也不是 panel，宿主不会调 renderPanel——
// 两个入口都不存在，所以只需要让文件非空。
//
// 【为什么不留 renderPanel】设过 renderPanel 也没用：宿主 panelModelOf/预热都先判
// action=="panel" 才往下走，settings 型永远进不去。留着只会让人误以为
// 「长按图标能开面板」——实际上长按走的是 showPluginMenu（开关 + 设置入口）。
//
// 设置项在 manifest.json 的 settings 里，宿主 TtsAudioCommit 直接读键值。
