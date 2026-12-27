这是一个外挂数据包的示例骨架。

它挂在 telebox 插件下面，内容会以 `@stickers-demo/<相对路径>` 出现在
插件的 ctx.assets / ctx.files / ctx.dictFiles 里，面板里也能直接
用 {"image":"@stickers-demo/x.png"} 渲染。

放自己的东西：
  stickers/*.png    贴纸图（会被列进 ctx.assets，kind=image）
  dict/*.txt        词库（会被列进 ctx.dictFiles）
  data/*.json       任意数据（列进 ctx.files，宿主不解析）

打包：python3 tools/meng_pack_data.py telebox-stickers-demo
