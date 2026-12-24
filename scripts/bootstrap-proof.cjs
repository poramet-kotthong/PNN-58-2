'use strict';
// Run locally on the administrator's trusted computer. No password in arguments/history.
const crypto=require('node:crypto');
const readline=require('node:readline');
async function hidden(prompt){
 if(!process.stdin.isTTY)throw Error('Run this command in an interactive terminal.');
 process.stdout.write(prompt);readline.emitKeypressEvents(process.stdin);process.stdin.setRawMode(true);process.stdin.resume();
 return await new Promise((resolve,reject)=>{
  let value='';
  const handler=(str,key)=>{
   if(key?.ctrl&&key.name==='c'){cleanup();reject(Error('Cancelled'));return;}
   if(key?.name==='return'||key?.name==='enter'){cleanup();resolve(value);return;}
   if(key?.name==='backspace'){value=Array.from(value).slice(0,-1).join('');return;}
   if(str&&!key?.ctrl&&!key?.meta&&str.length===1&&str.charCodeAt(0)>=32)value+=str;
  };
  function cleanup(){process.stdin.removeListener('keypress',handler);process.stdin.setRawMode(false);process.stdin.pause();process.stdout.write('\n');}
  process.stdin.on('keypress',handler);
 });
}
(async()=>{
 const password=await hidden('New password (16–200 characters; hidden): ');
 if(password.length<16||password.length>200)throw Error('Password length must be 16–200 characters.');
 if(password!==await hidden('Confirm password (hidden): '))throw Error('Passwords do not match.');
 const proof=crypto.scryptSync(password,'PNN/v3/password',32,{N:32768,r:8,p:3,maxmem:64*1024*1024}).toString('hex');
 console.log('Set BOOTSTRAP_PROOF in Apps Script (transient secret; do not share):\n'+proof);
})().catch(e=>{console.error(e.message);process.exitCode=1;});
