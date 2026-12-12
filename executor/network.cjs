const path=require("node:path");
const {spawn}=require("node:child_process");
const fetch=require("node-fetch");
const {HttpsProxyAgent}=require("https-proxy-agent");
const proxy=process.env.HTTPS_PROXY;
const agent=proxy?new HttpsProxyAgent(proxy):undefined;
async function transport(url,options={}){
  try{
    const response=await fetch(url,{...options,agent,timeout:10000});
    if(process.env.HERTZ_PYTHON&&[429,502,503,504].includes(response.status)){
      response.body?.destroy();throw Error("Upstream temporarily unavailable");
    }
    return response;
  }
  catch(first){
    const python=process.env.HERTZ_PYTHON;
    if(!python)throw first;
    const payload=JSON.stringify({url:String(url),method:options.method||"GET",headers:options.headers||{},body:options.body||null});
    return new Promise((resolve,reject)=>{
      const child=spawn(python,[path.join(__dirname,"network.py")],{stdio:["pipe","pipe","ignore"],windowsHide:true});
      const chunks=[];child.stdout.on("data",c=>chunks.push(c));child.on("error",reject);
      child.on("close",code=>{if(code!==0)return reject(first);try{const r=JSON.parse(Buffer.concat(chunks));resolve(new fetch.Response(r.body,{status:r.status}));}catch(e){reject(e);}});
      child.stdin.on("error",reject);child.stdin.end(payload);
    });
  }
}
module.exports={transport};
