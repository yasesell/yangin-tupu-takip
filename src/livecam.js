/* live camera scanning inside the app */
async function liveScan(){
  const ov=document.createElement("div"); ov.className="livecam";
  ov.innerHTML=`<video playsinline muted autoplay></video><div class="lframe" aria-hidden="true"></div><div class="lbar"><span>Barkodu veya QR kodu çerçeveye tutun</span><button type="button" class="btn">Kapat</button></div>`;
  document.body.appendChild(ov); const v=ov.querySelector("video"); let stop=()=>{}, done=false;
  const finish=code=>{ if(done) return; done=true; try{ stop(); }catch(e){} ov.remove(); if(code) onScan(code); else $("scan").focus(); };
  ov.querySelector("button").onclick=()=>finish(null);
  try{
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}},audio:false});
    stop=()=>stream.getTracks().forEach(t=>t.stop()); v.srcObject=stream; await v.play();
    let formats=[]; try{ formats=("BarcodeDetector" in window) ? await BarcodeDetector.getSupportedFormats() : []; }catch(e){}
    if (formats.includes("qr_code")){
      const d=new BarcodeDetector({formats:["code_128","code_39","ean_13","qr_code"].filter(f=>formats.includes(f))});
      const loop=async()=>{ if(done) return; try{ const r=await d.detect(v); if(r&&r[0]&&r[0].rawValue) return finish(r[0].rawValue); }catch(e){} setTimeout(loop,120); }; loop();
    } else if (window.ZXing && ZXing.BrowserMultiFormatReader){
      const rd=new ZXing.BrowserMultiFormatReader(); const prev=stop; stop=()=>{ try{ rd.reset(); }catch(e){} prev(); };
      rd.decodeFromStream(stream, v, (res)=>{ if(res && res.getText()) finish(res.getText()); });
    } else { finish(null); toast("Bu cihaz canlı okumayı desteklemiyor; fotoğrafla okutun."); $("camFile").click(); }
  }catch(e){ finish(null); toast("Kamera açılamadı ("+(e&&e.name||"izin yok")+"). Ayarlardan kamera iznini verin ya da fotoğrafla okutun."); $("camFile").value=""; $("camFile").click(); }
}
$("camBtn").onclick = () => { audioCtx(); if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) return liveScan(); $("camFile").value=""; $("camFile").click(); };
