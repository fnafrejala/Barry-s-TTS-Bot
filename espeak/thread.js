const {parentPort}=require('worker_threads');const fs=require('fs'),vm=require('vm'),path=require('path');
// Makes the browser Web Worker build of eSpeak run inside a Node worker thread
globalThis.self=globalThis;globalThis.WorkerGlobalScope=function(){};globalThis.importScripts=()=>{};
globalThis.location={pathname:'/espeak_worker.js'};
globalThis.XMLHttpRequest=class{open(m,u){this.u=u}send(){const b=fs.readFileSync(path.join(__dirname,'espeak_worker.data'));this.response=b.buffer.slice(b.byteOffset,b.byteOffset+b.length);setImmediate(()=>this.onload({}))}};
globalThis.postMessage=m=>parentPort.postMessage(m);
console.log=()=>{};
vm.runInThisContext(fs.readFileSync(path.join(__dirname,'espeak_worker.js'),'utf8'));
parentPort.on('message',d=>globalThis.onmessage({data:d}));
