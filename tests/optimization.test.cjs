'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createEmulator}=require('./emulator.cjs');
const release=require('../netlify/release.json');
const creds={username:'admin',password:'test-only-password-123'};
function setup(){
 const e=createEmulator();const installed=e.run('setupSystem()');assert.ok(installed.readyToDeploy);
 assert.equal(installed.errors.length,0);assert.equal(e.props.get('SCHEMA_VERSION'),'4');
 const token=e.call('login',creds).data.token;
 const ok=(action,data={},t=token)=>{
   const r=e.call(action,data,t);assert.ok(r.success,JSON.stringify(r));return r.data;
 };
 const dep=ok('saveDepartment',{department_name:'ฝ่าย A'});
 const studentId='0000000001',studentId2='0000000002';
 ok('saveStudent',{student_id:studentId,full_name:'ชื่อ ทดสอบ',department:'ฝ่าย A'});
 ok('saveStudent',{student_id:studentId2,full_name:'สมาชิก B',department:'ฝ่าย A'});
 const eventId=ok('saveEvent',{event_name:'ทดสอบ',event_date:'2027-01-01',start_time:'08:00',late_time:'08:30',end_time:'10:00',eligible_students:[studentId]}).id;
 ok('selectEvent',{eventId});
 return {e,ok,token,eventId,studentId,studentId2};
}
test('setupSystem idempotent, 4-file schema, migration preserves additional columns',()=>{
 const e=createEmulator();const a=e.run('setupSystem()');assert.ok(a.readyToDeploy);
 assert.ok(e.run('setupSystem()').readyToDeploy);
 assert.equal(e.getRows('Admins').length,1);
 assert.equal(e.props.get('SCHEMA_DB'),e.db.getId());
 assert.ok(e.sheets.get('Admins').data[0].includes('can_correct'));
 assert.equal(e.run('Object.keys(routes()).length'),40);
});
test('eligible students, live cache/revision, privacy invalidation, report and dashboard revision',()=>{
 const {e,ok,eventId,studentId,studentId2}=setup();
 assert.equal(e.call('getStudentById',{studentId:studentId2,eventId}).errorCode,'NOT_ELIGIBLE');
 const first=ok('getDisplay',{},'');e.zero();
 const next=ok('getDisplay',{revision:first.revision},'');assert.equal(next.notModified,true);
 assert.equal(e.metrics.read,0);
 const dash=ok('getDashboard',{includeOptions:true});e.zero();
 const unchanged=ok('getDashboard',{revision:dash.revision,includeOptions:false});assert.ok(unchanged.notModified);
 assert.equal(e.metrics.read,2); // Admins + Sessions remain authoritative
 const check=ok('getStudentById',{studentId,eventId},'');
 ok('saveAttendance',{studentId,eventId,ticket:check.ticket},'');
 const after=ok('getDisplay',{revision:first.revision},'');assert.equal(after.summary.attended,1);assert.notEqual(after.revision,first.revision);
 const roster=ok('getLiveRoster',{eventId});assert.equal(roster.summary.total,1);
 assert.equal(ok('getLiveRoster',{eventId,revision:roster.revision}).notModified,true);
 ok('saveSettings',{public_list:'off'});assert.equal(ok('getDisplay',{revision:after.revision},'').summary,null);
 assert.equal(ok('getReport',{eventId}).summary.attended,1);
 assert.equal(ok('getReport',{eventId,export:true}).items.length,1);
 assert.equal(ok('getStudents',{export:true}).items.length,2);
 e.setTime('2027-01-01T03:00:00Z');assert.equal(e.call('getStudentById',{studentId,eventId}).errorCode,'CLOSED');
});
test('database marker mismatch and schema diagnostics, lost cache rate counter retains account lock',()=>{
 const {e,ok}=setup();
 e.props.set('SCHEMA_DB','wrong');assert.equal(e.call('getActiveEvent').errorCode,'SCHEMA');e.props.set('SCHEMA_DB',e.db.getId());
 for(let i=0;i<8;i++){e.cache.clear();assert.equal(e.call('login',{...creds,password:'invalid-password'}).errorCode,'AUTH');}
 e.cache.clear();assert.equal(e.call('login',creds).errorCode,'RATE_LIMIT');
 e.setTime('2027-01-01T01:11:00Z');assert.ok(e.call('login',creds).success);
 assert.ok(ok('diagnostics').database);
});
test('proxy follows only approved GAS response redirect; timeout and invalid JSON are explicit',async t=>{
 const {handler}=require('../netlify/functions/api');
 process.env.GAS_URL='https://script.google.com/macros/s/TEST/exec';process.env.API_KEY='test-only';
 const original=global.fetch;t.after(()=>global.fetch=original);
 const ev={httpMethod:'POST',headers:{'x-pnn-client':'4'},body:JSON.stringify({...release,action:'pnn4',command:'health',data:{}})};
 let seen=0;
 global.fetch=async(url,o)=>{seen++;if(seen===1)return{status:302,headers:{get:()=> 'https://script.googleusercontent.com/macros/echo?x=test'}};
  assert.equal(o.method,'GET');assert.equal(o.body,undefined);
  return{ok:true,json:async()=>({...release,success:true,message:'ok',timestamp:'x',data:{database:true}})};
 };
 assert.equal((await handler(ev)).statusCode,200);assert.equal(seen,2);
 global.fetch=async()=>({status:302,headers:{get:()=> 'https://example.com/'}});
 assert.equal((await handler(ev)).statusCode,502);
 global.fetch=async()=>{const e=new Error('timeout');e.name='TimeoutError';throw e;};
 assert.equal((await handler(ev)).statusCode,504);
 global.fetch=async()=>({ok:true,json:async()=>{throw Error('bad');}});
 assert.equal((await handler(ev)).statusCode,502);
});
