// 用假 ctx 验证代码绘制播放器
const fs=require('fs');
global.window={};
eval(fs.readFileSync('pet_draw.js','utf8'));
const P=window.PET_DRAW.create();
let calls=0;
const ctx={save(){},restore(){},set fillStyle(v){this._f=v},get fillStyle(){return this._f},fillRect(){calls++}};
P.play('idle'); P.tick(600); P.draw(ctx,100,100,4);
console.log('idle rects',calls,'anim',P.animName(),'done',P.done());
calls=0;
P.play('happy'); P.tick(100); P.draw(ctx,100,100,4); console.log('happy rects',calls);
P.tick(1000); console.log('happy done',P.done());
