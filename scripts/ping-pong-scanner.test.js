const {test}=require('node:test'),assert=require('node:assert/strict');
const {parseInvite,Scanner}=require('../public/ping-pong-scanner');
const origin='https://silent-stage.example';
test('QR accepts only codes or same-service invitations, never arbitrary navigation',()=>{
 assert.equal(parseInvite(origin+'/ping-pong.html#join=ABCD1234',origin),'ABCD1234');assert.equal(parseInvite('abcd1234',origin),'ABCD1234');
 for(const invalid of ['javascript:alert(1)','https://phishing.test/ping-pong.html#join=ABCD1234',origin+'/admin.html#join=ABCD1234',origin+'/ping-pong.html#join=x','<script>x</script>',null,origin+'/ping-pong.html?join=ABCD1234'])assert.throws(()=>parseInvite(invalid,origin));
});
test('closing while camera permission is pending releases late camera stream',async()=>{
 let release,stops=0;const stream={getTracks:()=>[{stop:()=>stops++}]};const video={pause(){},play:async()=>{throw Error('should not play');}};const scanner=new Scanner({video,onCode(){},onStatus(){},media:{getUserMedia:()=>new Promise(r=>release=r)}});const pending=scanner.start();scanner.stop();release(stream);await pending;assert.equal(stops,1);assert.equal(scanner.stream,null);
});
test('camera unavailable is explicit and camera tracks stop',async()=>{
 const scanner=new Scanner({video:{pause(){}},media:null});await assert.rejects(scanner.start(),/HTTPS/);
 let stops=0;scanner.stream={getTracks:()=>[{stop:()=>stops++}]};scanner.stop();assert.equal(stops,1);assert.equal(scanner.stream,null);
});
