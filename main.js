// main.js - Manual WebRTC signaling example (Option 1 - Simple Mode)
//
// How it works:
// - Host clicks "Start Session": creates RTCPeerConnection + DataChannel, creates an offer (SDP) displayed as base64.
// - Host copies offer and sends to Peer (via any chat/email).
// - Peer pastes offer, creates RTCPeerConnection, sets remote description, creates answer (SDP) and displays it as base64.
// - Peer copies answer and sends it back to Host.
// - Host pastes answer and finishes connection. Data channel opens and peers sync chatboxes.
//
// This avoids any external signaling server. It requires manual copy/paste but is the simplest serverless approach.
//
// Notes: Uses public STUN servers. In some NAT cases a TURN server may be required and connections may fail.

(function(){
  const $ = id => document.getElementById(id);

  // UI elements
  const startHost = $('startHost'), joinPeer = $('joinPeer');
  const hostArea = $('hostArea'), peerArea = $('peerArea');
  const hostOffer = $('hostOffer'), copyOffer = $('copyOffer'), pasteAnswer = $('pasteAnswer'), hostAnswerInput = $('hostAnswerInput');
  const peerOfferInput = $('peerOfferInput'), createAnswer = $('createAnswer'), peerAnswer = $('peerAnswer'), copyAnswer = $('copyAnswer');
  const connStatus = $('connStatus');

  const boxA = $('boxA'), boxB = $('boxB');
  const lastA = $('lastA'), lastB = $('lastB');
  const clearA = $('clearA'), clearB = $('clearB');

  // Local fallback storage
  const LOCAL_KEYS = {A:'dualchatbox-A', B:'dualchatbox-B', META_A: 'dualchatbox-A:meta', META_B: 'dualchatbox-B:meta'};

  function humanTime(ts){ if(!ts) return '—'; return new Date(ts).toLocaleString(); }

  // WebRTC state
  let pc = null;
  let dc = null;
  let isHost = false;

  // STUN servers
  const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

  // utils
  function encode(obj){ return btoa(unescape(encodeURIComponent(JSON.stringify(obj)))); }
  function decode(str){ try{ return JSON.parse(decodeURIComponent(escape(atob(str)))); }catch(e){ return null; } }

  function setStatus(txt){ connStatus.textContent = txt; }

  // create peer connection
  function createPeerConnection() {
    pc = new RTCPeerConnection(rtcConfig);

    pc.oniceconnectionstatechange = () => {
      setStatus('ICE: ' + pc.iceConnectionState);
    };

    pc.onicecandidate = (ev) => {
      // We use full SDP exchange, so nothing needed here.
    };

    pc.ondatachannel = (ev) => {
      // For peers (non-host) the data channel arrives here.
      setupDataChannel(ev.channel);
    };

    return pc;
  }

  function setupDataChannel(channel){
    dc = channel;
    dc.onopen = () => {
      setStatus('Connected (datachannel open)');
      // send current state to peer so they have latest
      sendFullState();
    };
    dc.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        handleRemoteMessage(msg);
      } catch(e){}
    };
    dc.onclose = () => setStatus('Data channel closed');
    dc.onerror = () => setStatus('Data channel error');
  }

  function send(msg){
    if(dc && dc.readyState === 'open'){
      dc.send(JSON.stringify(msg));
    }
  }

  function sendFullState(){
    send({type:'fullstate', a: boxA.value, b: boxB.value, ts: Date.now()});
  }

  function handleRemoteMessage(msg){
    if(!msg || !msg.type) return;
    if(msg.type === 'update'){
      if(msg.box === 'A'){
        boxA.value = msg.text;
        lastA.textContent = 'Last: ' + humanTime(msg.ts);
      } else if(msg.box === 'B'){
        boxB.value = msg.text;
        lastB.textContent = 'Last: ' + humanTime(msg.ts);
      }
      // Save to local storage as well
      try { localStorage.setItem(msg.box === 'A' ? LOCAL_KEYS.A : LOCAL_KEYS.B, msg.text); localStorage.setItem(msg.box === 'A' ? LOCAL_KEYS.META_A : LOCAL_KEYS.META_B, JSON.stringify({ts: msg.ts})); }catch(e){}
    } else if(msg.type === 'fullstate'){
      // apply remote full state but do not overwrite if local is different? For simplicity, overwrite
      boxA.value = msg.a || '';
      boxB.value = msg.b || '';
      if(msg.ts){
        lastA.textContent = 'Last: ' + humanTime(msg.ts);
        lastB.textContent = 'Last: ' + humanTime(msg.ts);
      }
      try{ localStorage.setItem(LOCAL_KEYS.A, boxA.value); localStorage.setItem(LOCAL_KEYS.B, boxB.value); }catch(e){}
    }
  }

  // Debounced local input -> send updates
  function debounce(fn, wait=250){
    let t;
    return (...a)=>{ clearTimeout(t); t=setTimeout(()=>fn(...a), wait); };
  }

  const pushA = debounce(()=>{ const val=boxA.value; const msg={type:'update', box:'A', text: val, ts: Date.now()}; send(msg); localStorage.setItem(LOCAL_KEYS.A, val); localStorage.setItem(LOCAL_KEYS.META_A, JSON.stringify({ts: Date.now()})); lastA.textContent = 'Last: ' + humanTime(Date.now()); }, 200);
  const pushB = debounce(()=>{ const val=boxB.value; const msg={type:'update', box:'B', text: val, ts: Date.now()}; send(msg); localStorage.setItem(LOCAL_KEYS.B, val); localStorage.setItem(LOCAL_KEYS.META_B, JSON.stringify({ts: Date.now()})); lastB.textContent = 'Last: ' + humanTime(Date.now()); }, 200);

  boxA.addEventListener('input', pushA);
  boxB.addEventListener('input', pushB);

  clearA.addEventListener('click', ()=>{ if(confirm('Clear chatbox A for everyone?')){ boxA.value=''; pushA(); }});
  clearB.addEventListener('click', ()=>{ if(confirm('Clear chatbox B for everyone?')){ boxB.value=''; pushB(); }});

  // Local storage initial load
  try{
    const a = localStorage.getItem(LOCAL_KEYS.A);
    const b = localStorage.getItem(LOCAL_KEYS.B);
    const ma = JSON.parse(localStorage.getItem(LOCAL_KEYS.META_A) || 'null');
    const mb = JSON.parse(localStorage.getItem(LOCAL_KEYS.META_B) || 'null');
    if(a) boxA.value = a;
    if(b) boxB.value = b;
    if(ma) lastA.textContent = 'Last: ' + humanTime(ma.ts);
    if(mb) lastB.textContent = 'Last: ' + humanTime(mb.ts);
  }catch(e){}

  // Host flow
  startHost.addEventListener('click', async ()=>{
    isHost = true;
    hostArea.classList.remove('hidden');
    peerArea.classList.add('hidden');
    setStatus('Creating host offer...');
    pc = createPeerConnection();

    // Create data channel as host
    const channel = pc.createDataChannel('dualchatbox');
    setupDataChannel(channel);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    // Wait for ICE gathering to complete (or timeout)
    await waitForIceGatheringComplete(pc, 3000);

    // Export SDP as base64 JSON
    const sdpObj = {sdp: pc.localDescription.sdp, type: pc.localDescription.type};
    hostOffer.value = encode(sdpObj);
    setStatus('Offer ready — share with peer');
  });

  copyOffer.addEventListener('click', ()=>{
    hostOffer.select();
    document.execCommand('copy');
    copyOffer.textContent = 'Copied!';
    setTimeout(()=> copyOffer.textContent = 'Copy Offer', 1200);
  });

  pasteAnswer.addEventListener('click', async ()=>{
    const val = hostAnswerInput.value.trim();
    if(!val){ alert('Paste the peer answer into the textarea first.'); return; }
    const ans = decode(val);
    if(!ans || !ans.sdp) { alert('Invalid answer format.'); return; }
    try{
      await pc.setRemoteDescription(ans);
      setStatus('Connected (waiting for datachannel)...');
    }catch(e){
      alert('Failed to set remote description: ' + e);
    }
  });

  // Peer flow
  joinPeer.addEventListener('click', ()=>{
    isHost = false;
    peerArea.classList.remove('hidden');
    hostArea.classList.add('hidden');
    setStatus('Ready to accept offer (paste host offer)');
  });

  createAnswer.addEventListener('click', async ()=>{
    const val = peerOfferInput.value.trim();
    if(!val){ alert('Paste the host offer first.'); return; }
    const offerObj = decode(val);
    if(!offerObj || !offerObj.sdp){ alert('Invalid offer.'); return; }

    pc = createPeerConnection();
    await pc.setRemoteDescription(offerObj);

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    await waitForIceGatheringComplete(pc, 3000);

    const ansObj = {sdp: pc.localDescription.sdp, type: pc.localDescription.type};
    peerAnswer.value = encode(ansObj);
    setStatus('Answer created — copy it back to host');
  });

  copyAnswer.addEventListener('click', ()=>{
    peerAnswer.select();
    document.execCommand('copy');
    copyAnswer.textContent = 'Copied!';
    setTimeout(()=> copyAnswer.textContent = 'Copy Answer', 1200);
  });

  // Utility: Wait for ICE gathering to finish (or timeout)
  function waitForIceGatheringComplete(pc, timeout=3000){
    return new Promise((resolve)=>{
      if(pc.iceGatheringState === 'complete') return resolve();
      const t = setTimeout(()=> resolve(), timeout);
      function check(ev){ if(pc.iceGatheringState === 'complete'){ clearTimeout(t); pc.removeEventListener('icegatheringstatechange', check); resolve(); } }
      pc.addEventListener('icegatheringstatechange', check);
    });
  }

  // Expose a manual debug export (not needed but helpful)
  window._webrtc = { createOffer: async ()=> { if(!pc){ pc = createPeerConnection(); const ch = pc.createDataChannel('dualchatbox'); setupDataChannel(ch); const offer = await pc.createOffer(); await pc.setLocalDescription(offer); await waitForIceGatheringComplete(pc,3000); return encode({sdp: pc.localDescription.sdp, type: pc.localDescription.type}); } return null; } };

})();