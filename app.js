(() => {
  const cfg = window.APP_CONFIG || {};
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const pages = ["home","request","success","track","support","adminLogin","admin"];
  let sb = null, lastCredentials = null, currentChat = null, adminRows = [], selectedId = null, realtime = null;
  const labels = {pending:"Yeni başvuru",reviewing:"İnceleniyor",approved:"Onaylandı",alternative_offered:"Alternatif tarih önerildi",rejected:"Reddedildi",cancelled:"İptal edildi"};
  const today = new Date(); today.setMinutes(today.getMinutes()-today.getTimezoneOffset());
  const minDate = today.toISOString().slice(0,10);
  $("#year").textContent = new Date().getFullYear();

  function showPage(name){ pages.forEach(p=>$("#"+p+"Page").classList.toggle("active",p===name)); window.scrollTo({top:0,behavior:"smooth"}); }
  function msg(el,text,type=""){el.textContent=text;el.className="message "+type;}
  function ready(){ if(!window.supabase || !cfg.supabaseUrl || !cfg.supabaseAnonKey || cfg.supabaseUrl.includes("PROJE-ID")) {alert("Önce config.js dosyasına Supabase Project URL ve anon public key bilgilerini girin.");return false;} if(!sb) sb=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey);return true; }
  // 128-bit rastgele anahtar: güvenliği korurken önceki 48 karakterlik anahtardan daha kısa.
  function randomToken(){const a=new Uint8Array(16);crypto.getRandomValues(a);let bin="";for(const b of a)bin+=String.fromCharCode(b);return btoa(bin).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");}
  const SAVED_KEY="ucgen_saved_applications_v1";
  function savedApplications(){try{return JSON.parse(localStorage.getItem(SAVED_KEY)||"[]");}catch{return [];}}
  function saveApplication(item){try{const all=savedApplications().filter(x=>x.code!==item.code);all.unshift(item);localStorage.setItem(SAVED_KEY,JSON.stringify(all.slice(0,30)));populateSavedApplications();return true;}catch{return false;}}
  function populateSavedApplications(){
    const all=savedApplications();
    ["#trackForm","#supportLookup"].forEach(sel=>{
      const form=$(sel);if(!form)return;let pick=form.querySelector(".saved-application-select");
      if(!pick){pick=document.createElement("label");pick.className="saved-application-label";pick.innerHTML='<span>Kayıtlı başvurularınız (bu cihazda)</span><select class="saved-application-select"><option value="">Başvuru seçin...</option></select>';form.insertBefore(pick,form.firstElementChild);pick=pick.querySelector("select");}
      const selected=pick.value;pick.innerHTML='<option value="">Başvuru seçin...</option>'+all.map(x=>`<option value="${esc(x.code)}">${esc(x.code)} · ${esc(x.plate||"Başvuru")}</option>`).join("");pick.value=all.some(x=>x.code===selected)?selected:"";
      pick.onchange=()=>{const item=all.find(x=>x.code===pick.value);if(item){form.elements.code.value=item.code;form.elements.token.value=item.token;}};
    });
  }
  function code(){return "MM-"+new Date().getFullYear()+"-"+crypto.randomUUID().slice(0,6).toUpperCase();}
  function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
  function fmtDate(d){if(!d)return "-";return new Date(d+"T12:00:00").toLocaleDateString("tr-TR",{day:"2-digit",month:"long",year:"numeric"});}
  function go(page){if(page==="admin"&&!sb){showPage("adminLogin");return;}showPage(page);}
  $$("[data-page]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.page)));
  $("#brandHome").addEventListener("click",e=>{e.preventDefault();showPage("home")});
  $("#startRequest").addEventListener("click",()=>{if(!ready())return;$("#requestForm").reset();$$('input[type=date]',$("#dateFields")).forEach(x=>x.min=minDate);$$(".file-name").forEach(x=>x.textContent="Dosya seçmek için dokunun");msg($("#requestMessage"),"");showPage("request")});
  $("#openAdmin").addEventListener("click",()=>{if(!ready())return;showPage("adminLogin")});
  $("#goTrack").addEventListener("click",()=>{if(lastCredentials){$("#trackForm").elements.code.value=lastCredentials.code;$("#trackForm").elements.token.value=lastCredentials.token;}showPage("track");if(lastCredentials)$("#trackForm").requestSubmit();});
  populateSavedApplications();
  $$('input[type=file]').forEach(inp=>inp.addEventListener("change",()=>{const span=inp.parentElement.querySelector(".file-name");span.textContent=inp.files[0]?.name||"Dosya seçmek için dokunun"}));
  $$('input[type=date]').forEach(inp=>inp.min=minDate);

  $("#requestForm").addEventListener("submit",async e=>{
    e.preventDefault();if(!ready())return;
    const form=$("#requestForm"), fd=new FormData(form), button=$("#submitRequest");
    const name=fd.get("full_name").trim(), phone=fd.get("phone").trim(), plate=fd.get("plate").trim().toUpperCase(), make=fd.get("make").trim(), model=fd.get("model").trim();
    const dates=[fd.get("date1"),fd.get("date2"),fd.get("date3")].filter(Boolean);
    if(new Set(dates).size!==dates.length){msg($("#requestMessage"),"Aynı tarihi birden fazla kez seçemezsiniz.","error");return;}
    if(dates.some(d=>d<minDate)){msg($("#requestMessage"),"Geçmiş bir tarih seçemezsiniz.","error");return;}
    const reg=fd.get("registration"), label=fd.get("vehicle_label");
    for(const f of [reg,label]){if(!f||!f.size){msg($("#requestMessage"),"İki belgeyi de yüklemelisiniz.","error");return;}if(f.size>8*1024*1024){msg($("#requestMessage"),"Her dosya en fazla 8 MB olabilir.","error");return;}}
    const allowed=["image/jpeg","image/png","application/pdf"];if(!allowed.includes(reg.type)||!allowed.includes(label.type)){msg($("#requestMessage"),"Yalnızca JPG, PNG veya PDF yükleyebilirsiniz.","error");return;}
    button.disabled=true;button.textContent="Başvurunuz gönderiliyor...";
    const requestId=crypto.randomUUID(), requestCode=code(), token=randomToken();
    try{
      const paths=[];
      for(const [kind,file] of [["ruhsat",reg],["etiket",label]]){
        const ext=file.name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g,"")||"bin";
        const path=`${requestId}/${kind}.${ext}`;
        const {error}=await sb.storage.from("application-documents").upload(path,file,{upsert:false,contentType:file.type});
        if(error)throw error;paths.push(path);
      }
      const {error}=await sb.rpc("submit_vehicle_request",{p_request_id:requestId,p_request_code:requestCode,p_access_token:token,p_full_name:name,p_phone:phone,p_plate:plate,p_make:make,p_model:model,p_preferred_dates:dates,p_document_paths:paths});
      if(error)throw error;
      lastCredentials={code:requestCode,token};
      saveApplication({code:requestCode,token,plate,createdAt:new Date().toISOString()});
      $("#successCode").textContent=requestCode;
      $("#successToken").textContent=token;
      $("#copyCredentials").onclick=async()=>{const text=`Başvuru numarası: ${requestCode}\nÖzel erişim anahtarı: ${token}`;try{if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(text);}else{throw new Error("clipboard unavailable");}msg($("#credentialMessage"),"Başvuru numarası ve erişim anahtarı kopyalandı.","ok");}catch{const ta=document.createElement("textarea");ta.value=text;ta.setAttribute("readonly","");ta.style.position="fixed";ta.style.opacity="0";document.body.appendChild(ta);ta.select();let copied=false;try{copied=document.execCommand("copy");}catch{}ta.remove();if(copied)msg($("#credentialMessage"),"Başvuru bilgileri kopyalandı.","ok");else msg($("#credentialMessage"),"Kopyalama yapılamadı. Başvuru numarası ve anahtarını basılı tutarak seçip kopyalayabilirsiniz.","error");}};
      msg($("#credentialMessage"),"Başvurunuz bu cihazda otomatik kaydedildi. Takip ve destek ekranında kayıtlı başvurularınızdan seçebilirsiniz.","ok");
      populateSavedApplications();
      showPage("success");
    }catch(err){console.error(err);msg($("#requestMessage"),"Başvuru gönderilemedi: "+(err.message||"Bilinmeyen hata")+". Supabase kurulumunu ve SQL adımlarını kontrol edin.","error");}
    finally{button.disabled=false;button.innerHTML='Başvuruyu gönder <span>→</span>';}
  });

  async function lookup(codeVal,tokenVal){
    const {data,error}=await sb.rpc("customer_get_request",{p_request_code:codeVal.trim(),p_access_token:tokenVal.trim()});
    if(error)throw error;if(!data||data.error)throw new Error("Başvuru bulunamadı veya erişim anahtarı hatalı.");return data;
  }
  $("#trackForm").addEventListener("submit",async e=>{
    e.preventDefault();if(!ready())return;msg($("#trackMessage"),"Sorgulanıyor...");
    $("#trackResult").classList.add("hidden");
    const form=$("#trackForm");try{const d=await lookup(form.querySelector('[name="code"]').value,form.querySelector('[name="token"]').value);renderTracking(d);}
    catch(err){msg($("#trackMessage"),err.message,"error");}
  });
  function renderTracking(d){
    const el=$("#trackResult");el.classList.remove("hidden");
    el.innerHTML=`<span class="eyebrow">BAŞVURU DURUMU</span><h3>${esc(d.request_code)}</h3><p><span class="status ${esc(d.status)}">${esc(labels[d.status]||d.status)}</span></p><div class="detail-grid"><div class="detail-field"><small>Ad soyad</small><b>${esc(d.full_name)}</b></div><div class="detail-field"><small>Plaka</small><b>${esc(d.plate)}</b></div></div><p><b>Gönderdiğiniz tarihler</b></p><div class="date-chips">${(d.preferred_dates||[]).length?(d.preferred_dates||[]).map(x=>`<span class="date-chip">${esc(fmtDate(x))}</span>`).join(""):'<span class="hint">Tarih tercihi belirtilmedi.</span>'}</div>${d.confirmed_date?`<div class="notice"><b>Onaylanan randevu günü:</b> ${esc(fmtDate(d.confirmed_date))}<br><b>Saat:</b> ${esc(d.confirmed_time||"İşletme tarafından bildirilecek")}</div>`:""}${d.admin_note?`<p><b>İşletme notu:</b> ${esc(d.admin_note)}</p>`:""}<p class="hint">Mesajlaşmak için Destek bölümünü kullanabilirsiniz.</p>`;
    msg($("#trackMessage"),"Başvurunuz bulundu.","ok");
  }

  $("#supportLookup").addEventListener("submit",async e=>{
    e.preventDefault();if(!ready())return;const form=$("#supportLookup");const codeValue=form.querySelector('[name="code"]').value.trim(),tokenValue=form.querySelector('[name="token"]').value.trim();msg($("#supportMessage"),"Görüşme açılıyor...");
    try{const d=await lookup(codeValue,tokenValue);currentChat={code:codeValue,token:tokenValue,id:d.id};$("#chatTitle").textContent="Başvuru "+d.request_code;$("#chatBox").classList.remove("hidden");await refreshChat();showPage("support");}
    catch(err){msg($("#supportMessage"),err.message,"error");}
  });
  async function refreshChat(){
    if(!currentChat)return;const {data,error}=await sb.rpc("customer_get_messages",{p_request_code:currentChat.code,p_access_token:currentChat.token});
    if(error)throw error;const box=$("#chatMessages");box.innerHTML="";
    (data||[]).forEach(m=>{const b=document.createElement("div");b.className="bubble "+(m.sender==="customer"?"mine":"");b.textContent=m.body;const s=document.createElement("small");s.textContent=(m.sender==="customer"?"Siz":"İşletme")+" · "+new Date(m.created_at).toLocaleString("tr-TR");b.appendChild(s);box.appendChild(b);});box.scrollTop=box.scrollHeight;
  }
  $("#refreshChat").addEventListener("click",()=>refreshChat().catch(e=>msg($("#chatMessage"),e.message,"error")));
  $("#chatForm").addEventListener("submit",async e=>{
    e.preventDefault();const form=$("#chatForm"),input=form.querySelector('[name="body"]'),body=input.value.trim();if(!currentChat||!body)return;
    const send=form.querySelector('button[type="submit"],button');send.disabled=true;
    try{const {error}=await sb.rpc("customer_send_message",{p_request_code:currentChat.code,p_access_token:currentChat.token,p_body:body});
      if(error)throw error;input.value="";msg($("#chatMessage"),"Mesaj gönderildi.","ok");await refreshChat();
    }catch(err){msg($("#chatMessage"),err.message||"Mesaj gönderilemedi.","error");}finally{send.disabled=false;}
  });

  $("#adminLoginForm").addEventListener("submit",async e=>{
    e.preventDefault();if(!ready())return;const f=$("#adminLoginForm");msg($("#adminLoginMessage"),"Giriş yapılıyor...");
    const {data,error}=await sb.auth.signInWithPassword({email:f.elements.email.value,password:f.elements.password.value});
    if(error){msg($("#adminLoginMessage"),"Giriş başarısız: "+error.message,"error");return;}
    const {data:staff,error:staffErr}=await sb.from("staff").select("user_id,role").eq("user_id",data.user.id).maybeSingle();
    if(staffErr||!staff){await sb.auth.signOut();msg($("#adminLoginMessage"),"Bu hesap yönetici olarak yetkilendirilmemiş.","error");return;}
    await loadAdmin();showPage("admin");
  });
  $("#adminLogout").addEventListener("click",async()=>{if(realtime)sb.removeChannel(realtime);await sb.auth.signOut();showPage("home")});
  $("#reloadAdmin").addEventListener("click",loadAdmin);
  $("#statusFilter").addEventListener("change",renderList);
  $("#adminSearch").addEventListener("input",renderList);
  async function checkSession(){
    if(!ready())return;const {data}=await sb.auth.getSession();if(data.session){const {data:staff}=await sb.from("staff").select("user_id").eq("user_id",data.session.user.id).maybeSingle();if(staff){await loadAdmin();showPage("admin");}}
  }
  async function loadAdmin(){
    const {data,error}=await sb.from("appointments").select("*").order("created_at",{ascending:false});
    if(error){alert("Başvurular alınamadı: "+error.message);return;}adminRows=data||[];
    $("#statTotal").textContent=adminRows.length;$("#statPending").textContent=adminRows.filter(x=>["pending","reviewing"].includes(x.status)).length;$("#statApproved").textContent=adminRows.filter(x=>x.status==="approved").length;
    renderList();
    if(realtime)sb.removeChannel(realtime);
    realtime=sb.channel("admin-appointments").on("postgres_changes",{event:"*",schema:"public",table:"appointments"},()=>loadAdmin()).subscribe();
  }
  function renderList(){
    const status=$("#statusFilter").value,q=$("#adminSearch").value.toLocaleLowerCase("tr-TR");
    const rows=adminRows.filter(r=>(status==="all"||r.status===status)&&[r.full_name,r.plate,r.request_code].some(v=>(v||"").toLocaleLowerCase("tr-TR").includes(q)));
    $("#requestList").innerHTML=rows.length?rows.map(r=>`<button class="request-item ${selectedId===r.id?"selected":""}" data-id="${r.id}"><b>${esc(r.full_name)} · ${esc(r.plate)}</b><small>${esc(r.request_code)} · ${new Date(r.created_at).toLocaleDateString("tr-TR")}</small><span class="status ${esc(r.status)}">${esc(labels[r.status]||r.status)}</span></button>`).join(""):'<div class="empty-state">Bu filtrede başvuru bulunamadı.</div>';
    $$(".request-item").forEach(b=>b.addEventListener("click",()=>{selectedId=b.dataset.id;renderList();renderDetail(adminRows.find(x=>x.id===selectedId));}));
  }
  async function renderDetail(r){
    if(!r)return;const el=$("#requestDetail");
    el.innerHTML=`<span class="eyebrow">BAŞVURU DETAYI</span><h3>${esc(r.full_name)} · ${esc(r.plate)}</h3><span class="status ${esc(r.status)}">${esc(labels[r.status]||r.status)}</span><div class="detail-grid"><div class="detail-field"><small>Başvuru numarası</small><b>${esc(r.request_code)}</b></div><div class="detail-field"><small>Telefon</small><b>${esc(r.phone)}</b></div><div class="detail-field"><small>Araç markası</small><b>${esc(r.make)}</b></div><div class="detail-field"><small>Araç modeli</small><b>${esc(r.model)}</b></div><div class="detail-field"><small>Başvuru tarihi</small><b>${esc(new Date(r.created_at).toLocaleString("tr-TR"))}</b></div></div><p><b>Müşterinin tercih ettiği günler</b></p><div class="date-chips">${(r.preferred_dates||[]).length?(r.preferred_dates||[]).map(d=>`<span class="date-chip">${esc(fmtDate(d))}</span>`).join(""):'<span class="hint">Müşteri tarih tercihi belirtmedi.</span>'}</div><p><b>Belgeler</b></p><div id="docLinks" class="doc-links">Belgeler hazırlanıyor...</div><div class="admin-actions"><h3>Başvuruyu sonuçlandır</h3><div class="form-grid"><label>Onaylanan / önerilen gün<input id="decisionDate" type="date" min="${minDate}"></label><label>Saat (onay için)<input id="decisionTime" type="time"></label></div><label>İşletme notu / müşteriye açıklama<input id="decisionNote" maxlength="500" placeholder="Müşteriye iletilecek açıklama"></label><div class="form-grid"><button class="primary" id="approveBtn">Günü ve saati onayla</button><button class="outline-button" id="alternativeBtn">Alternatif gün öner</button><button class="outline-button" id="reviewBtn">İncelemede tut</button><button class="outline-button" id="rejectBtn">Reddet</button></div><div id="decisionMessage" class="message"></div><div class="delete-request-row"><button class="danger-button" id="deleteRequestBtn" type="button">Başvuruyu ve belgelerini kalıcı olarak sil</button></div></div>`;
    const docBox=$("#docLinks");
    if(r.document_paths?.length){const links=[];for(const p of r.document_paths){const {data,error}=await sb.storage.from("application-documents").createSignedUrl(p,300);if(!error)links.push(`<a href="${esc(data.signedUrl)}" target="_blank" rel="noopener">${p.includes("/ruhsat.")?"Ruhsat belgesini aç":"Araç etiketini aç"}</a>`);}docBox.innerHTML=links.join("")||"Belge bağlantısı oluşturulamadı.";}else docBox.textContent="Belge bulunamadı.";
    const {data:msgs,error:msgsError}=await sb.from("messages").select("id,sender,body,created_at").eq("appointment_id",r.id).order("created_at",{ascending:true});
    const chatSection=document.createElement("section");chatSection.className="admin-actions";chatSection.innerHTML='<h3>Başvuru mesajları</h3><div id="adminChatMessages" class="chat-messages"></div><form id="adminReplyForm" class="chat-compose"><input name="body" maxlength="2000" required placeholder="Müşteriye cevap yazın..."><button class="primary">Yanıtla</button></form><div id="adminReplyMessage" class="message"></div>';
    el.appendChild(chatSection);
    const chatMessages=$("#adminChatMessages");
    if(msgsError){chatMessages.textContent="Mesajlar yüklenemedi: "+msgsError.message;}
    else if(!msgs?.length){chatMessages.textContent="Henüz mesaj yok.";}
    else msgs.forEach(m=>{const b=document.createElement("div");b.className="bubble "+(m.sender==="staff"?"mine":"");b.textContent=m.body;const sm=document.createElement("small");sm.textContent=(m.sender==="staff"?"Personel":"Müşteri")+" · "+new Date(m.created_at).toLocaleString("tr-TR");b.appendChild(sm);chatMessages.appendChild(b);});
    $("#adminReplyForm").addEventListener("submit",async ev=>{ev.preventDefault();const form=$("#adminReplyForm"),input=form.querySelector('[name="body"]'),body=input.value.trim();if(!body)return;const submit=form.querySelector("button");submit.disabled=true;try{const {data:userData}=await sb.auth.getUser();if(!userData?.user)throw new Error("Yönetici oturumu bulunamadı. Yeniden giriş yapın.");const {error}=await sb.from("messages").insert({appointment_id:r.id,sender:"staff",sender_user_id:userData.user.id,body});if(error)throw error;input.value="";msg($("#adminReplyMessage"),"Yanıt gönderildi.","ok");await renderDetail(r);}catch(err){msg($("#adminReplyMessage"),"Yanıt gönderilemedi: "+err.message,"error");}finally{submit.disabled=false;}});
    $("#deleteRequestBtn").onclick=async()=>{
      const ok=confirm(`${r.request_code} numaralı başvuru, mesajları ve yüklenen belgeleri kalıcı olarak silinecek. Bu işlem geri alınamaz. Devam edilsin mi?`);
      if(!ok)return;
      // Dosyaları doğrudan storage.objects tablosundan değil, Supabase Storage API ile sil.
      if(r.document_paths?.length){
        const {error:storageError}=await sb.storage.from("application-documents").remove(r.document_paths);
        if(storageError){msg($("#decisionMessage"),"Belgeler silinemedi: "+storageError.message+". Storage silme iznini kontrol edin.","error");return;}
      }
      const {error}=await sb.rpc("admin_delete_vehicle_request",{p_appointment_id:r.id});
      if(error){msg($("#decisionMessage"),"Belgeler silindi ancak başvuru kaydı silinemedi: "+error.message,"error");return;}
      selectedId=null;
      $("#requestDetail").innerHTML='<div class="empty-state">Başvuru ve ilişkili belgeler silindi.</div>';
      await loadAdmin();
    };
    $("#approveBtn").onclick=()=>decide(r,"approved");$("#alternativeBtn").onclick=()=>decide(r,"alternative_offered");$("#reviewBtn").onclick=()=>decide(r,"reviewing");$("#rejectBtn").onclick=()=>decide(r,"rejected");
  }
  async function decide(r,status){
    const date=$("#decisionDate").value,time=$("#decisionTime").value,note=$("#decisionNote").value.trim();
    if(status==="approved"&&(!date||!time)){msg($("#decisionMessage"),"Onay için kesin gün ve saat girmelisiniz.","error");return;}
    if(status==="alternative_offered"&&!date){msg($("#decisionMessage"),"Alternatif gün önermelisiniz.","error");return;}
    const update={status,admin_note:note||null,confirmed_date:status==="rejected"||status==="reviewing"?null:date||null,confirmed_time:status==="approved"?time:null,updated_at:new Date().toISOString()};
    const {error}=await sb.from("appointments").update(update).eq("id",r.id);
    if(error){msg($("#decisionMessage"),"Kaydedilemedi: "+error.message,"error");return;}
    msg($("#decisionMessage"),"Başvuru güncellendi.","ok");await loadAdmin();renderDetail(adminRows.find(x=>x.id===r.id));
  }
  checkSession();
})();