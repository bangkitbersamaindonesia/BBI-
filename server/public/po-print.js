const button=document.querySelector('#print-po');
let pending;
async function api(path,options){const response=await fetch(path,options);const data=await response.json();if(!response.ok)throw Error(data.error??'Gagal mencatat status cetak.');return data;}
button.addEventListener('click',async()=>{
 button.disabled=true;
 try{
  const me=await api('/api/me');
  if(!pending){const snapshot=await api('/api/state');pending={action:'po.print',input:{id:button.dataset.poId},revision:snapshot.revision,requestId:crypto.randomUUID().replaceAll('-','')};}
  await api('/api/command',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':me.csrf},body:JSON.stringify(pending)});
  pending=undefined;
  window.print();
 }catch(error){if(!(error instanceof TypeError))pending=undefined;window.alert(error.message);}
 finally{button.disabled=false;}
});
