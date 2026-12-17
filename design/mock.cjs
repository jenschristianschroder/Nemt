const {chromium}=require("playwright")
const fs=require('fs')
;(async()=>{
let b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']})
let p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:1.5})
for(let i=0;i<8;i++){
if(i===7)await p.setViewportSize({width:1320,height:840})
await p.goto('http://127.0.0.1:3122/design/views.html?view='+i)
await p.evaluate(()=>document.fonts.ready)
await p.screenshot({path:'design/'+i+'.png'})
}
await b.close()
})()
