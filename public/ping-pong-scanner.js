(function(global){
 'use strict';
 function parseInvite(value,origin){
  if(typeof value!=='string'||value.length>2048)throw Error('Este QR Code não é um convite Silent Stage.');
  const raw=value.trim();if(/^[A-Z0-9_-]{8}$/i.test(raw))return raw.toUpperCase();
  let url;try{url=new URL(raw);}catch{throw Error('Este QR Code não é um convite Silent Stage.');}
  if(url.origin!==origin||url.pathname!=='/ping-pong.html'||url.username||url.password)throw Error('Leia um convite do Silent Stage deste serviço.');
  const code=new URLSearchParams(url.hash.slice(1)).get('join');
  if(!code||!/^[A-Z0-9_-]{8}$/i.test(code))throw Error('O convite não contém um código válido.');
  return code.toUpperCase();
 }
 class Scanner{
  constructor({video,onCode,onStatus,decode=global.jsQR,media=global.navigator?.mediaDevices}){Object.assign(this,{video,onCode,onStatus,decode,media});this.generation=0;this.timer=null;this.stream=null;}
  async start(){
   this.stop();const generation=this.generation;
   if(!this.media?.getUserMedia)throw Error('A câmera precisa de HTTPS e de permissão neste aparelho. Digite o código para continuar.');
   const stream=await this.media.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
   if(generation!==this.generation){stream.getTracks().forEach(t=>t.stop());return;}
   this.stream=stream;this.video.srcObject=stream;
   try{await this.video.play();}catch(e){this.stop();throw e;}
   if(generation!==this.generation)return;
   if(typeof this.decode!=='function'){this.stop();throw Error('O leitor não pôde ser carregado. Digite o código para continuar.');}
   this.started=Date.now();this.canvas=document.createElement('canvas');this.context=this.canvas.getContext('2d',{willReadFrequently:true});
   this.onStatus('Aponte para o QR Code exibido no outro aparelho.');this.scan(generation);
  }
  scan(generation){
   if(generation!==this.generation)return;
   if(Date.now()-this.started>90000){this.stop();this.onStatus('Leitura pausada. Toque em Ler QR Code para tentar novamente.');return;}
   try{
    if(this.video.readyState>=2&&this.video.videoWidth){
     const scale=Math.min(1,640/this.video.videoWidth);this.canvas.width=Math.round(this.video.videoWidth*scale);this.canvas.height=Math.round(this.video.videoHeight*scale);
     this.context.drawImage(this.video,0,0,this.canvas.width,this.canvas.height);const image=this.context.getImageData(0,0,this.canvas.width,this.canvas.height),qr=this.decode(image.data,image.width,image.height,{inversionAttempts:'attemptBoth'});
     if(qr){try{const code=parseInvite(qr.data,location.origin);this.stop();this.onCode(code);return;}catch(e){this.onStatus(e.message);}}
    }
   }catch{this.stop();this.onStatus('A leitura foi interrompida. Feche e tente novamente.');return;}
   this.timer=setTimeout(()=>this.scan(generation),180);
  }
  stop(){this.generation++;clearTimeout(this.timer);this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;if(this.video){this.video.pause();this.video.srcObject=null;}}
 }
 if(typeof module!=='undefined'&&module.exports)module.exports={parseInvite,Scanner};
 else global.PingPongScanner={parseInvite,Scanner};
})(typeof globalThis!=='undefined'?globalThis:this);
