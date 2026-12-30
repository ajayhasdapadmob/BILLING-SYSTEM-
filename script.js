const K="aromatic_pos_complete_v2";const LEGACY_KEYS=["aromatic_pos_complete_v1","aromatic_pos_complete_v1_backup","aromatic_pos_complete_v2_backup"];let db={items:[],bills:[],customers:[],purchases:[],duePayments:[],salesReturns:[],operators:[{id:"OP001",name:"Admin",pin:"1234",role:"Admin"}],settings:{shop:"AROMATIC POS",address:"",phone:"",gstin:"",upi:"9353689775@upi",prefix:"INV",currency:"₹",gst:5,printer:"58",authorization:"",digitalSignature:""}};let bill=[],pay="Cash",payData={};
let editingBillId=null;let editingPurchaseId=null;let editingQuotationId=null;let quotationItems=[];
let op=null;const $=x=>document.getElementById(x),M=n=>`${db.settings.currency}${Number(n||0).toFixed(2)}`,today=()=>new Date().toISOString().slice(0,10);const CLOUD_API="https://intello-electric-backend.onrender.com";
let cloudToken="",cloudVersion=0,cloudReady=false,cloudSaving=false,cloudDirty=false,cloudTimer=null,cloudPoll=null;
function save(){localStorage.setItem(K,JSON.stringify(db));localStorage.setItem(K+"_backup",JSON.stringify(db));if(cloudReady&&!cloudApplying){cloudDirty=true;clearTimeout(cloudTimer);cloudTimer=setTimeout(syncCloud,900)}}
function hasLocalPOSData(x){return !!(x&&(["items","bills","customers","purchases","duePayments"].some(k=>Array.isArray(x[k])&&x[k].length)))}
function mergeCloudDB(cloud,local){let out=normalizeDB(cloud)||normalizeDB({})||db;const keys=["items","bills","customers","purchases"];
  keys.forEach(k=>{const m=new Map((out[k]||[]).map(v=>[String(v.id??JSON.stringify(v)),v]));(local?.[k]||[]).forEach(v=>m.set(String(v.id??JSON.stringify(v)),{...(m.get(String(v.id??JSON.stringify(v)))||{}),...v}));out[k]=Array.from(m.values())});
  const due=new Map();[...(out.duePayments||[]),...(local?.duePayments||[])].forEach(v=>due.set(JSON.stringify(v),v));out.duePayments=Array.from(due.values());
  const pins=new Map((local?.operators||[]).map(v=>[String(v.id),v.pin]));out.operators=(out.operators||[]).map(v=>({...v,pin:pins.get(String(v.id))||v.pin||""}));
  if(local?.settings&&Object.keys(local.settings).length)out.settings={...out.settings,...local.settings};
  return normalizeDB(out)||out;
}
async function cloudRequest(path,options={}){const headers={"Content-Type":"application/json",...(options.headers||{})};if(cloudToken)headers.Authorization="Bearer "+cloudToken;const r=await fetch(CLOUD_API+path,{...options,headers});let j={};try{j=await r.json()}catch(_){}if(!r.ok){const err=new Error(j.error||j.message||("Server error "+r.status));err.status=r.status;throw err}return j}
let cloudApplying=false;
async function syncCloud(){if(!cloudReady||!cloudToken||cloudSaving||!cloudDirty)return;cloudSaving=true;cloudDirty=false;try{let result=await cloudRequest("/api/pos/data",{method:"PUT",body:JSON.stringify({data:db,version:cloudVersion})});cloudVersion=result.version;setCloudStatus("Cloud sync OK")}catch(e){if(String(e.message).includes("409")||e.status===409){try{let latest=await cloudRequest("/api/pos/data");cloudVersion=latest.version;cloudApplying=true;db=mergeCloudDB(latest.data,db);cloudApplying=false;localStorage.setItem(K,JSON.stringify(db));localStorage.setItem(K+"_backup",JSON.stringify(db));cloudDirty=true;setTimeout(syncCloud,250)}catch(err){cloudDirty=true;setCloudStatus("Sync conflict: "+err.message)}}else{cloudDirty=true;setCloudStatus("Sync pending: "+e.message)}}finally{cloudSaving=false}}
function setCloudStatus(message){const el=$("loginMessage");if(el&&message)el.textContent=message;console.log("INTELLO cloud:",message)}
async function pullCloud(){if(!cloudReady||cloudDirty||cloudSaving)return;try{const latest=await cloudRequest("/api/pos/data");if(latest.version!==cloudVersion){cloudApplying=true;const localOperators=db.operators;db=normalizeDB(latest.data)||db;db.operators=(db.operators||[]).map(v=>({...v,pin:localOperators.find(o=>String(o.id)===String(v.id))?.pin||v.pin||""}));cloudVersion=latest.version;localStorage.setItem(K,JSON.stringify(db));localStorage.setItem(K+"_backup",JSON.stringify(db));refresh();setCloudStatus("Cloud data updated")}}catch(e){console.warn("Cloud refresh failed:",e.message)}finally{cloudApplying=false}}
function startCloudPolling(){clearInterval(cloudPoll);cloudPoll=setInterval(pullCloud,15000)}function normalizeDB(x){if(!x||typeof x!=="object")return null;let d={...db,...x,settings:{...db.settings,...(x.settings||{})}};d.items=(d.items||[]).map(i=>({...i,modelName:i.modelName||"",actualMrp:i.actualMrp??i.mrp??0,deliveryDate:i.deliveryDate||"",guarantee:i.guarantee||"",openingStock:Number(i.openingStock??i.stock??0)}));d.bills=d.bills||[];d.customers=d.customers||[];d.purchases=d.purchases||[];d.duePayments=d.duePayments||[];d.salesReturns=Array.isArray(d.salesReturns)?d.salesReturns:[];d.quotations=Array.isArray(d.quotations)?d.quotations:[];d.operators=d.operators?.length?d.operators:[{id:"OP001",name:"Admin",pin:"1234",role:"Admin"}];return d}function load(){
  try{
    const candidates=[];
    for(let n=0;n<localStorage.length;n++){
      const key=localStorage.key(n);
      if(!key) continue;
      try{
        const raw=localStorage.getItem(key);
        if(!raw || raw.length<2) continue;
        const x=JSON.parse(raw);
        if(x && typeof x==="object" && (Array.isArray(x.items)||Array.isArray(x.bills)||Array.isArray(x.customers)||Array.isArray(x.purchases)||Array.isArray(x.duePayments))){
          const score=(x.items?.length||0)*1000000+(x.bills?.length||0)*10000+(x.customers?.length||0)*100+(x.purchases?.length||0)*10+(x.duePayments?.length||0);
          candidates.push({key,x,score});
        }
      }catch(_){}
    }
    candidates.sort((a,b)=>b.score-a.score);
    const best=candidates[0];
    if(best){
      db=normalizeDB(best.x)||db;
      if(best.key!==K) save();
      console.log("AROMATIC storage loaded from:",best.key,"items:",db.items.length,"bills:",db.bills.length,"customers:",db.customers.length);
    }
  }catch(e){console.error("Storage load failed",e)}
}function uid(p){return p+Date.now().toString(36)+Math.random().toString(36).slice(2,5)}function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
window.login=login;
async function login(){let a=$("loginUser").value.trim(),b=$("loginPass").value.trim();$("loginMessage").textContent="Connecting to cloud...";try{const local=normalizeDB(db);const auth=await cloudRequest("/api/pos/login",{method:"POST",body:JSON.stringify({id:a,pin:b})});cloudToken=auth.token;sessionStorage.cloudToken=cloudToken;const latest=await cloudRequest("/api/pos/data");cloudVersion=latest.version;const localHasData=hasLocalPOSData(local);cloudApplying=true;db=localHasData?mergeCloudDB(latest.data,local):(normalizeDB(latest.data)||db);cloudApplying=false;op=auth.operator;const localOp=(local?.operators||[]).find(x=>String(x.id)===String(op.id));op={...op,pin:localOp?.pin||b};if(!db.operators.some(x=>String(x.id)===String(op.id)))db.operators.push(op);else db.operators=db.operators.map(x=>String(x.id)===String(op.id)?{...x,...op}:x);sessionStorage.op=op.id;localStorage.setItem(K,JSON.stringify(db));localStorage.setItem(K+"_backup",JSON.stringify(db));cloudReady=true;$("loginScreen").classList.add("hidden");$("app").classList.remove("hidden");$("operatorDisplay").textContent=`${op.name} (${op.role})`;refresh();newBill();if(localHasData){cloudDirty=true;syncCloud()}startCloudPolling();setCloudStatus("Cloud connected") }catch(e){cloudApplying=false;$("loginMessage").textContent=e.message||"Cloud login failed";}}
function logout(){clearInterval(cloudPoll);cloudReady=false;cloudToken="";sessionStorage.clear();location.reload()}function showPage(id,btn){document.querySelectorAll(".page").forEach(x=>x.classList.remove("active-page"));$(id).classList.add("active-page");document.querySelectorAll(".nav-btn").forEach(x=>x.classList.remove("active"));if(btn)btn.classList.add("active");if(id==="dashboardPage")dashboard();if(id==="itemsPage")renderItems();if(id==="customersPage")renderCustomers();if(id==="customerPaymentsPage")renderCustomerPayments();if(id==="purchasePaymentsPage")renderPurchasePayments();if(id==="duesPage")renderDues();if(id==="settingsPage")renderSettings();if(id==="reportsPage"){if(!$("reportFrom").value){let d=new Date();d.setDate(1);$("reportFrom").value=d.toISOString().slice(0,10)}if(!$("reportTo").value)$("reportTo").value=today();reports()}}
function refresh(){
  dashboard();
  renderItems();
  renderBills();
  renderSalesReturnInvoices();
  renderSalesReturns();
  renderQuotations();
  renderCustomers();
  renderDues();

  renderSettings();

  populateItems();
  populateCustomers();
  populatePurchaseItems();

  renderPurchases();
  renderCustomerPayments();
  renderPurchasePayments();

  $("shopTitle").textContent=db.settings.shop;
}
                                                                                                                                                                                                                                                                                                                 function nextNo(){return `${db.settings.prefix||"IE"}-${String(db.bills.length+1).padStart(5,"0")}`}function newBill(){editingBillId=null;bill=[];pay="Cash";payData={};$("billNo").textContent=nextNo();$("overallDiscount").value=0;$("received").value=0;$("change").value=M(0);$("billCustomerName").value="";$("billCustomerMobile").value="";$("billCustomerState").value="Karnataka";$("billPONumber").value="";$("saleDeliveryDate").value=today();$("saleGuarantee").value="";$("upiBox").classList.add("hidden");$("multiBox").classList.add("hidden");$("chequeBox").classList.add("hidden");
$("chequeNumber").value="";
$("chequeBank").value="";
$("chequeDate").value="";
$("chequeAmount").value="";document.querySelectorAll(".pay-btn").forEach((x,i)=>x.classList.toggle("selected",i===0));renderBill();calculate()}
function saveSalesReturn(){
  const billId=$("returnInvoiceSelect").value;
  const b=db.bills.find(x=>x.id===billId);

  if(!b)return alert("Please select original invoice.");

  const inputs=[...document.querySelectorAll(".return-qty")];
  const returnedItems=[];

  inputs.forEach(input=>{
    const qty=Number(input.value||0);
    const index=Number(input.dataset.index);
    const soldItem=b.items[index];
    if(!soldItem){
  alert("Invalid invoice item. Please refresh and try again.");
  return;
}
    if(!Number.isInteger(qty)||qty<0){
      return;
    }

    if(qty>0){
      const previous=(db.salesReturns||[])
        .filter(r=>r.billId===b.id)
        .flatMap(r=>r.items||[])
        .filter(x=>x.itemId===soldItem.itemId)
        .reduce((sum,x)=>sum+Number(x.qty||0),0);

      const remaining=Number(soldItem.qty||0)-previous;

      if(qty>remaining){
        return;
      }

      returnedItems.push({
        itemId:soldItem.itemId,
        name:db.items.find(i=>i.id===soldItem.itemId)?.name||"Item",
        qty,
        unitAmount:Number(input.dataset.unitAmount||0),
        amount:qty*Number(input.dataset.unitAmount||0)
      });
    }
  });

  if(inputs.some(input=>{
    const qty=Number(input.value||0);
    return !Number.isInteger(qty)||qty<0||
      qty>Number(input.dataset.remaining||0);
  })){
    return alert("Please enter a valid return quantity.");
  }

  if(!returnedItems.length){
    return alert("Please enter return quantity.");
  }

  const amount=returnedItems.reduce((sum,x)=>sum+x.amount,0);
  const refundMethod=$("returnRefundMethod").value;
  const customer=db.customers.find(c=>c.id===b.customerId);
if(refundMethod==="UPI"&&!$("returnUPIRef").value.trim()){
  if(!confirm("UPI Transaction Reference is empty. Do you want to continue?")){
    return;
  }
}

if(!["Cash","UPI","Due Adjustment"].includes(refundMethod)){
  return alert("Invalid refund method.");
}
  let dueAdjusted=0;

  if(refundMethod==="Due Adjustment"){
    if(!customer||Number(customer.due||0)<=0){
      return alert("Customer has no outstanding due.");
    }

    dueAdjusted=Math.min(amount,Number(customer.due||0));

    if(dueAdjusted<amount){
      return alert("Return amount is greater than customer due. Please use Cash or UPI refund.");
    }
  }

  const lastReturnNumber=Math.max(
  Number(db.settings.salesReturnCounter||0),
  ...(db.salesReturns||[]).map(r=>{
    const match=String(r.returnNo||"").match(/^IE-RET-(\d+)$/i);
    return match?Number(match[1]):0;
  })
);

const nextReturnNumber=lastReturnNumber+1;

db.settings.salesReturnCounter=nextReturnNumber;

const returnNo="IE-RET-"+String(nextReturnNumber).padStart(5,"0");

  const record={
    id:uid("RET"),
    returnNo,
    billId:b.id,
    invoice:b.invoice,
    customerId:b.customerId||"",
    customerName:b.customerName||"Walk-in Customer",
    date:new Date().toISOString(),
    items:returnedItems,
    amount:Number(amount.toFixed(2)),
    refundMethod,
    upiRef:$("returnUPIRef").value.trim(),
    dueAdjusted
  };

  if(refundMethod==="Due Adjustment"){
    customer.due=Math.max(0,Number(customer.due||0)-dueAdjusted);
  }

  returnedItems.forEach(x=>{
    const item=db.items.find(i=>i.id===x.itemId);
    if(item){
      item.stock=Number(item.stock||0)+x.qty;
    }
  });

  db.salesReturns=db.salesReturns||[];
  db.salesReturns.push(record);

  save();
  refresh();

  $("returnInvoiceSelect").value=b.id;
  renderSelectedSalesReturn();

  $("returnUPIRef").value="";

  alert("Sales Return saved successfully.");
}                                                                                                                                                                                                                                                                                                                 
function newQuotation(){
  editingQuotationId=null;
  quotationItems=[];
  $("quotationFormTitle").textContent="New Quotation";
  $("quotationCustomerName").value="";
  $("quotationCustomerMobile").value="";
  $("quotationCustomerState").value="Karnataka";
  $("quotationQty").value=1;

  $("quotationItemSelect").innerHTML=
    '<option value="">Select Item</option>'+
    db.items.map(i=>`<option value="${i.id}">${i.name} - ${i.modelName||""}</option>`).join("");

  renderQuotationItems();
  showPage("quotationsPage",document.querySelectorAll(".nav-btn")[3]);
}


function addQuotationItem(){
  const id=$("quotationItemSelect").value;
  const item=db.items.find(i=>String(i.id)===String(id));
  const qty=Number($("quotationQty").value);

  if(!item)return alert("Please select an item");
  if(!qty||qty<=0)return alert("Enter valid quantity");

  const saleRate=Number(item.salePrice ?? item.sale ?? 0);

  quotationItems.push({
    itemId:item.id,
    name:item.name,
    modelName:item.modelName||"",
    qty,
    rate:saleRate,
    gst:Number(item.gst??db.settings.gst??0)
  });

  renderQuotationItems();
}


function renderQuotationItems(){
  $("quotationItemsBody").innerHTML=quotationItems.map((x,n)=>{
    const total=x.qty*x.rate*(1+x.gst/100);
    return `<tr>
      <td>${esc(x.name)}</td>
      <td>${x.qty}</td>
      <td>${M(x.rate)}</td>
      <td>${x.gst}%</td>
      <td>${M(total)}</td>
      <td><button class="danger-btn" onclick="removeQuotationItem(${n})">Remove</button></td>
    </tr>`;
  }).join("");

  const total=quotationItems.reduce((s,x)=>s+x.qty*x.rate*(1+x.gst/100),0);
  $("quotationGrandTotal").textContent=M(total);
}

function removeQuotationItem(index){
  quotationItems.splice(index,1);
  renderQuotationItems();
}
function saveQuotation(){
  if(!quotationItems.length)return alert("Please add at least one item");

  const name=$("quotationCustomerName").value.trim();
  if(!name)return alert("Enter customer name");

  const total=quotationItems.reduce(
    (s,x)=>s+x.qty*x.rate*(1+x.gst/100),0
  );

  const quotation={
    id:editingQuotationId||("QT"+Date.now()),
    quotationNo:editingQuotationId
      ?db.quotations.find(q=>q.id===editingQuotationId)?.quotationNo
      :"QT-"+Date.now(),
    date:today(),
    customerName:name,
    customerMobile:$("quotationCustomerMobile").value.trim(),
    customerState:$("quotationCustomerState").value,
    items:quotationItems.map(x=>({...x})),
    total
  };

  if(editingQuotationId){
    const index=db.quotations.findIndex(q=>q.id===editingQuotationId);
    if(index>=0)db.quotations[index]=quotation;
  }else{
    db.quotations.push(quotation);
  }

  save();
  cancelQuotation();
  renderQuotations();
  alert("Quotation saved successfully");
}

function cancelQuotation(){
  editingQuotationId=null;
  quotationItems=[];
  $("quotationFormTitle").textContent="New Quotation";
  $("quotationCustomerName").value="";
  $("quotationCustomerMobile").value="";
  $("quotationCustomerState").value="Karnataka";
  $("quotationQty").value=1;
  renderQuotationItems();
}
function renderQuotations(){
  const search=($("quotationSearch").value||"").toLowerCase();

  const list=db.quotations.filter(q=>
    [q.quotationNo,q.customerName,q.customerMobile]
      .some(v=>String(v||"").toLowerCase().includes(search))
  );

  $("quotationsBody").innerHTML=list.map(q=>`
    <tr>
      <td>${esc(q.quotationNo)}</td>
      <td>${esc(q.date)}</td>
      <td>${esc(q.customerName)}</td>
      <td>${esc(q.customerMobile||"-")}</td>
      <td>${M(q.total)}</td>
      <td>
        <button onclick="printQuotation('${q.id}')">Print</button>
        <button onclick="editQuotation('${q.id}')">Edit</button>
        <button class="danger-btn" onclick="deleteQuotation('${q.id}')">Delete</button>
        <button class="primary" onclick="convertQuotation('${q.id}')">Convert to Bill</button>
      </td>
    </tr>
  `).join("")||'<tr><td colspan="6" class="empty">No quotations found</td></tr>';
}
function editQuotation(id){
  const q=db.quotations.find(x=>String(x.id)===String(id));
  if(!q)return alert("Quotation not found");

  editingQuotationId=q.id;
  quotationItems=(q.items||[]).map(x=>({...x}));

  $("quotationFormTitle").textContent="Edit Quotation";
  $("quotationCustomerName").value=q.customerName||"";
  $("quotationCustomerMobile").value=q.customerMobile||"";
  $("quotationCustomerState").value=q.customerState||"Karnataka";

  $("quotationItemSelect").innerHTML=
    '<option value="">Select Item</option>'+
    db.items.map(i=>`<option value="${i.id}">${esc(i.name)} - ${esc(i.modelName||"")}</option>`).join("");

  renderQuotationItems();
  showPage("quotationsPage",document.querySelectorAll(".nav-btn")[3]);
}

function deleteQuotation(id){
  const q=db.quotations.find(x=>String(x.id)===String(id));
  if(!q)return alert("Quotation not found");

  if(!confirm("Delete this quotation?"))return;

  db.quotations=db.quotations.filter(x=>String(x.id)!==String(id));
  save();
  renderQuotations();
  alert("Quotation deleted");
}
function printQuotation(id){
  const q=db.quotations.find(x=>String(x.id)===String(id));
  if(!q)return alert("Quotation not found");

  const rows=q.items.map((x,i)=>`
    <tr>
      <td>${i+1}</td>
      <td>${esc(x.name)}<br>${esc(x.modelName||"")}</td>
      <td>${x.qty}</td>
      <td>${M(x.rate)}</td>
      <td>${x.gst}%</td>
      <td>${M(x.qty*x.rate*(1+x.gst/100))}</td>
    </tr>
  `).join("");

  const w=window.open("","_blank");
  if(!w)return alert("Please allow pop-ups to print quotation");

  w.document.write(`
    <!doctype html>
    <html>
    <head>
      <title>Quotation ${esc(q.quotationNo)}</title>
      <style>
        body{font-family:Arial,sans-serif;padding:25px;color:#222}
        h1,h2{text-align:center;margin:5px}
        .center{text-align:center}
        .line{border-top:1px solid #555;margin:15px 0}
        .row{display:flex;justify-content:space-between;margin:8px 0}
        table{width:100%;border-collapse:collapse;margin-top:20px}
        th,td{border:1px solid #888;padding:9px;text-align:left}
        th{background:#eee}
        .total{text-align:right;font-size:20px;font-weight:bold;margin-top:20px}
        .note{margin-top:35px}
        @page{size:A4;margin:15mm}
        @media print{button{display:none}}
      </style>
    </head>
    <body>
      <h1>${esc(db.settings.shop||"INTELLO ELECTRIC")}</h1>
      <p class="center">${esc(db.settings.address||"")}</p>
      <p class="center">Phone: ${esc(db.settings.phone||"")}</p>
      <div class="line"></div>
      <h2>QUOTATION</h2>
      <div class="row"><b>Quotation No: ${esc(q.quotationNo)}</b><b>Date: ${esc(q.date)}</b></div>
      <p><b>Customer:</b> ${esc(q.customerName)}</p>
      <p><b>Mobile:</b> ${esc(q.customerMobile||"-")}</p>
      <p><b>State:</b> ${esc(q.customerState||"Karnataka")}</p>
      <table>
        <thead><tr><th>Sl.</th><th>Item</th><th>Qty</th><th>Rate</th><th>GST</th><th>Total</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="total">Grand Total: ${M(q.total)}</div>
      <div class="note">
        <p><b>Note:</b> This is a quotation only, not a tax invoice.</p>
        <p>Prices and availability are subject to confirmation.</p>
        <br><br>
        <p>Authorized Signature: __________________</p>
      </div>
      <button onclick="window.print()">Print Quotation</button>
    </body>
    </html>
  `);

  w.document.close();
}
function convertQuotation(id){
  const q=db.quotations.find(x=>String(x.id)===String(id));
  if(!q)return alert("Quotation not found");

  if(!q.items||!q.items.length)
    return alert("Quotation has no items");

  // Check item availability and total required stock
  const required={};

  for(const x of q.items){
    const item=db.items.find(i=>String(i.id)===String(x.itemId));

    if(!item)
      return alert("Item not found: "+x.name);

    required[x.itemId]=(required[x.itemId]||0)+Number(x.qty||0);
  }

  for(const itemId in required){
    const item=db.items.find(i=>String(i.id)===String(itemId));

    if(required[itemId]>Number(item.stock||0)){
      return alert("Insufficient stock for "+item.name);
    }
  }

  if(!confirm("Convert this quotation into a new bill?"))
    return;

  // Start a fresh bill
  newBill();

  $("billCustomerName").value=q.customerName||"";
  $("billCustomerMobile").value=q.customerMobile||"";
  $("billCustomerState").value=q.customerState||"Karnataka";

  // Copy quotation items into billing
  bill=q.items.map(x=>({
    itemId:x.itemId,
    qty:Number(x.qty||0),
    rate:Number(x.rate||0),
    gst:Number(x.gst||0),
    discount:0,
    deliveryDate:today(),
    guarantee:""
  }));

  pay="Cash";
  payData={};

  renderBill();
  calculate();

  showPage(
    "billingPage",
    document.querySelector('.nav-btn[onclick*="billingPage"]')
  );

  alert("Quotation converted. Please check the bill and click Save Bill.");
}
function populateItems(){
  console.log("Total Items:", db.items.length);
  console.log("Items Data:", db.items);

  $("itemSelect").innerHTML =
    '<option value="">Select Item</option>' +
    db.items.map(i =>
      `<option value="${i.id}">${esc(i.name)}</option>`
    ).join("");
}function populateCustomers(){$("customerSelect").innerHTML='<option value="">Walk-in Customer</option>'+db.customers.map(c=>`<option value="${c.id}">${esc(c.name)} - ${esc(c.mobile)}</option>`).join("")}
$("customerSelect").onchange=()=>{let c=db.customers.find(x=>x.id===$("customerSelect").value);if(c){$("billCustomerName").value=c.name;$("billCustomerMobile").value=c.mobile}};
$("itemSelect").onchange=()=>{
    let i=db.items.find(x=>x.id===$("itemSelect").value);
    if(i){
        $("barcodeInput").value=i.barcode||"";
        $("stockHint").textContent=`Available: ${i.stock} ${i.unit}`;
    }else{
        $("barcodeInput").value="";
        $("stockHint").textContent="";
    }
}
function findBarcode(){let q=$("barcodeInput").value.trim().toLowerCase(),i=db.items.find(x=>String(x.barcode).toLowerCase()===q);if(!i)return alert("Barcode not found");$("itemSelect").value=i.id;addItem();$("barcodeInput").value=""}async function scanBarcode(){if(!("BarcodeDetector"in window))return alert("Barcode scanning is not supported here. Enter barcode manually.");let f=document.createElement("input");f.type="file";f.accept="image/*";f.capture="environment";f.onchange=async()=>{try{let d=new BarcodeDetector(),c=await d.detect(await createImageBitmap(f.files[0]));if(c[0]){$("barcodeInput").value=c[0].rawValue;findBarcode()}else alert("No barcode found")}catch(e){alert("Scan failed")}};f.click()}
function addItem(){let i=db.items.find(x=>x.id===$("itemSelect").value),q=Number($("itemQty").value||1);if(!i)return alert("Select item");if(q<=0||q>i.stock)return alert("Invalid quantity/stock");let delivery=$("saleDeliveryDate").value||today(),guarantee=$("saleGuarantee").value.trim();let x=bill.find(a=>a.itemId===i.id);if(x){x.qty+=q;if(delivery)x.deliveryDate=delivery;if(guarantee)x.guarantee=guarantee;}else bill.push({itemId:i.id,qty:q,rate:i.salePrice,gst:i.gst,discount:0,deliveryDate:delivery,guarantee});renderBill();calculate()}
function renderBill(){
  $("billBody").innerHTML=bill.length?bill.map((x,n)=>{
    let i=db.items.find(a=>a.id===x.itemId),g=x.qty*x.rate,d=Math.min(g,g*(x.discount||0)/100),t=g-d,tax=t*x.gst/100;
    return `<tr>
      <td>${esc(i.name)}</td>
      <td>${esc(i.modelName||"-")}</td>
      <td><input style="width:70px" type="number" value="${x.qty}" min="1" onchange="qty(${n},this.value)"></td>
      <td>${M(x.rate)}</td>
      <td>${M(i.actualMrp??i.mrp)}</td>
      <td>${esc(x.deliveryDate||"-")}</td>
      <td>${esc(x.guarantee||"-")}</td>
      <td><input style="width:70px" type="number" value="${x.discount||0}" min="0" max="100" step="0.01" onchange="disc(${n},this.value)">%</td>
      <td>${x.gst}%</td>
      <td>${M(t+tax)}</td>
      <td><button class="delete-small" onclick="bill.splice(${n},1);renderBill();calculate()">×</button></td>
    </tr>`
  }).join(""):'<tr><td colspan="12" class="empty">No items added</td></tr>'
}

function qty(n,v){let q=Number(v),i=db.items.find(x=>x.id===bill[n].itemId);if(q>0&&q<=i.stock)bill[n].qty=q;renderBill();calculate()}function disc(n,v){bill[n].discount=Math.min(100,Math.max(0,Number(v)||0));renderBill();calculate()}

function totals(){
  let sub=0,itemDiscount=0,tax=0;
  let cgst=0,sgst=0,igst=0;

 const isKarnataka=String(
  $("billCustomerState")?.value||"Karnataka"
).trim().toLowerCase()==="karnataka";

  const settingCGST=Number(db.settings.cgst||0);
  const settingSGST=Number(db.settings.sgst||0);
  const settingIGST=Number(db.settings.igst||0);

  bill.forEach(x=>{
    let gross=Number(x.qty||0)*Number(x.rate||0);
    let discount=Math.min(
      gross,
      gross*Number(x.discount||0)/100
    );

    let taxable=gross-discount;

    sub+=gross;
    itemDiscount+=discount;
    tax+=taxable;

    let itemGST=Number(x.gst||0);

    if(isKarnataka){

  if(settingCGST>0 && settingSGST>0){
    cgst+=taxable*settingCGST/100;
    sgst+=taxable*settingSGST/100;
  }else{
    cgst+=taxable*itemGST/200;
    sgst+=taxable*itemGST/200;
  }

}else{
  let rate=settingIGST>0?settingIGST:itemGST;
  igst+=taxable*rate/100;
 }
});

  let odPct=Math.min(
    100,
    Math.max(0,Number($("overallDiscount").value||0))
  );

  let od=Math.min(tax,tax*odPct/100);
  let ratio=tax?(tax-od)/tax:1;

  cgst*=ratio;
  sgst*=ratio;
  igst*=ratio;

  let ta=Math.max(0,tax-od);
  let gst=cgst+sgst+igst;

  let raw=ta+gst;
  let grand=Math.round(raw);

  return {
    sub,
    itemDiscount,
    od,
    odPct,
    tax:ta,
    gst,
    cgst,
    sgst,
    igst,
    raw,
    grand,
    round:grand-raw
  };
}
function calculate(){
  let t=totals();

  $("subtotal").textContent=M(t.sub);
  $("itemDiscount").textContent=M(t.itemDiscount+t.od);
  $("taxable").textContent=M(t.tax);

  $("cgstTotal").textContent=M(t.cgst);
  $("sgstTotal").textContent=M(t.sgst);
  $("igstTotal").textContent=M(t.igst);

  $("roundOff").textContent=M(t.round);
  $("grandTotal").textContent=M(t.grand);
  $("upiAmount").textContent=M(t.grand);
  $("change").value=M(Number($("received").value||0)-t.grand);
  $("billStatus").textContent=status(t.grand);

  if(pay==="UPI"){
    let u=`upi://pay?pa=${encodeURIComponent(db.settings.upi)}&pn=${encodeURIComponent(db.settings.shop)}&am=${t.grand.toFixed(2)}&cu=INR`;
    $("upiQr").src="https://api.qrserver.com/v1/create-qr-code/?size=250x250&data="+encodeURIComponent(u);
    $("upiIdDisplay").textContent=db.settings.upi;
  }
}function status(total){if(pay==="Credit")return"DUE";if(pay==="Multiple")return"PAID";let r=Number($("received").value||0);return r>=total?"PAID":r?"PARTIAL":"UNPAID"}function setPay(p,b){
  pay=p;
  payData={};

  document.querySelectorAll(".pay-btn").forEach(x=>x.classList.remove("selected"));
  b.classList.add("selected");

  $("upiBox").classList.toggle("hidden",p!=="UPI");
  $("multiBox").classList.toggle("hidden",p!=="Multiple");
  $("chequeBox").classList.toggle("hidden",p!=="Cheque");

  if(p==="Cash")$("received").value=0;
  if(p==="UPI")$("received").value=totals().grand;
  if(p==="Card")$("received").value=totals().grand;
  if(p==="Credit")$("received").value=0;

  if(p==="Cheque"){
    $("received").value=0;
    $("chequeNumber").value="";
    $("chequeBank").value="";
    $("chequeDate").value=new Date().toISOString().slice(0,10);
    $("chequeAmount").value=totals().grand;
  }

  calculate();
}
function confirmUPI(){let r=$("upiRef").value.trim();if(!r)return alert("Enter UPI reference");payData={ref:r};$("received").value=totals().grand;calculate()}function applyMultiple(){let x={Cash:+$("mCash").value||0,UPI:+$("mUpi").value||0,Card:+$("mCard").value||0,Credit:+$("mCredit").value||0},s=Object.values(x).reduce((a,b)=>a+b,0);if(Math.abs(s-totals().grand)>.01)return alert("Multiple payment must equal grand total");payData={...x,ref:$("multiRef").value};$("received").value=s;calculate()}
function deleteBill(id){
  const b=db.bills.find(x=>x.id===id);
  if(!b)return alert("Bill not found");
if(b.payment==="Cheque"&&
   (b.paymentData?.status==="Cleared"||b.paymentData?.status==="Bounced")){
  return alert("Processed cheque bill cannot be deleted.");
}
  const hasPayments=(db.duePayments||[])
    .some(p=>p.customerId===b.customerId);

  if(hasPayments){
    return alert("This bill cannot be deleted because customer due payments are recorded separately.");
  }

  if(!confirm("Delete invoice "+b.invoice+"? This action cannot be undone."))return;

  (b.items||[]).forEach(x=>{
    const item=db.items.find(i=>i.id===x.itemId);
    if(item)item.stock=(Number(item.stock)||0)+Number(x.qty||0);
  });

  const customer=db.customers.find(c=>c.id===b.customerId);

  if(customer){
    customer.totalPurchase=Math.max(0,(Number(customer.totalPurchase)||0)-Number(b.grand||0));
    customer.due=Math.max(0,(Number(customer.due)||0)-Number(b.due||0));
  }

  db.bills=db.bills.filter(x=>x.id!==id);

  save();
  refresh();

  alert("Bill deleted successfully.");
}
function editBill(id){
  const b=db.bills.find(x=>x.id===id);
  if(!b)return alert("Bill not found");
if(b.payment==="Cheque"&&
   (b.paymentData?.status==="Cleared"||b.paymentData?.status==="Bounced")){
  return alert("Processed cheque bill cannot be edited.");
}
  const hasPayments=(db.duePayments||[])
    .some(p=>p.customerId===b.customerId);

  if(hasPayments){
    return alert("This bill cannot be edited because customer due payments are recorded separately.");
  }

  editingBillId=id;
  bill=structuredClone(b.items||[]);
  pay=b.payment||"Cash";
  payData=structuredClone(b.paymentData||{});

  $("billNo").textContent=b.invoice||"";
  $("billCustomerName").value=b.customerName||"";
  $("billCustomerMobile").value=b.mobile||"";
  $("billCustomerState").value=b.customerState||"Karnataka";
  $("billPONumber").value=b.poNumber||"";
  $("overallDiscount").value=b.odPct||0;
  $("received").value=b.received||0;

  $("upiBox").classList.toggle("hidden",pay!=="UPI");
  $("multiBox").classList.toggle("hidden",pay!=="Multiple");
$("chequeBox").classList.toggle("hidden",pay!=="Cheque");

$("chequeNumber").value=payData.chequeNumber||"";
$("chequeBank").value=payData.chequeBank||"";
$("chequeDate").value=payData.chequeDate||"";
$("chequeAmount").value=payData.chequeAmount||"";
  $("upiRef").value=payData.ref||"";
  $("mCash").value=payData.Cash||0;
  $("mUpi").value=payData.UPI||0;
  $("mCard").value=payData.Card||0;
  $("mCredit").value=payData.Credit||0;
  $("multiRef").value=payData.ref||"";

  document.querySelectorAll(".pay-btn").forEach(x=>{
    x.classList.toggle("selected",
      x.textContent.trim().toLowerCase().includes(pay.toLowerCase())
    );
  });

  renderBill();
  calculate();

  showPage("billingPage",document.querySelector('[onclick*="billingPage"]'));
alert("Bill loaded. Ab changes karke Update Bill dabaiye.");
}
function saveBill(){
  if(!bill.length)return alert("Add items");

  let t=totals();

  if(pay==="UPI"&&!payData.ref)
    return alert("Confirm UPI first");

  if(pay==="Multiple"&&!Object.keys(payData).length)
    return alert("Apply multiple payment");

  let name=$("billCustomerName").value.trim()||"Walk-in Customer";
  let mobile=$("billCustomerMobile").value.trim();
  let poNumber=$("billPONumber").value.trim();
  let customerState=$("billCustomerState").value||"Karnataka";

  let received=pay==="Cheque"
  ?0
  :Math.max(0,+($("received").value||0));

if(pay==="Cheque"){
  const chequeNumber=$("chequeNumber").value.trim();
  const chequeBank=$("chequeBank").value.trim();
  const chequeDate=$("chequeDate").value;
  const chequeAmount=Number($("chequeAmount").value||0);

  if(!chequeNumber)return alert("Enter Cheque Number");
  if(!chequeBank)return alert("Enter Bank Name");
  if(!chequeDate)return alert("Select Cheque Date");
  if(chequeAmount<=0)return alert("Enter valid Cheque Amount");
  if(chequeAmount>t.grand)return alert("Cheque Amount cannot exceed Grand Total");

  payData={
    chequeNumber,
    chequeBank,
    chequeDate,
    chequeAmount,
    status:"Pending"
  };
}
  let due=Math.max(0,t.grand-received);

  if(received>t.grand){
    return alert("Received amount cannot exceed Grand Total");
  }

  // EDIT EXISTING BILL
  if(editingBillId){
    const old=db.bills.find(x=>x.id===editingBillId);
    if(!old)return alert("Original bill not found");
       const hasSalesReturn=(db.salesReturns||[])
      .some(r=>r.billId===old.id);

    if(hasSalesReturn){
      return alert("This bill cannot be edited because Sales Return records exist.");
    }
    if((db.duePayments||[]).some(p=>p.customerId===old.customerId)){
      return alert("This bill cannot be edited because customer due payments are recorded separately.");
    }

    // Check stock before changing anything
    const required={};

    bill.forEach(x=>{
      required[x.itemId]=(required[x.itemId]||0)+Number(x.qty||0);
    });

    const oldQty={};

    (old.items||[]).forEach(x=>{
      oldQty[x.itemId]=(oldQty[x.itemId]||0)+Number(x.qty||0);
    });

    for(const itemId in required){
      const item=db.items.find(x=>x.id===itemId);
      if(!item)return alert("An item in this bill no longer exists.");

      const available=(Number(item.stock)||0)+(oldQty[itemId]||0);

      if(required[itemId]>available){
        return alert("Insufficient stock for "+item.name);
      }
    }

    const oldCustomer=db.customers.find(c=>c.id===old.customerId);

    let customer=db.customers.find(c=>mobile&&c.mobile===mobile);

    if(mobile&&!customer){
      customer={
        id:uid("C"),
        name,
        mobile,
        totalPurchase:0,
        due:0
      };
      db.customers.push(customer);
    }

    // Restore old bill stock
    (old.items||[]).forEach(x=>{
      const item=db.items.find(i=>i.id===x.itemId);
      if(item)item.stock=(Number(item.stock)||0)+Number(x.qty||0);
    });

    // Deduct updated bill stock
    bill.forEach(x=>{
      const item=db.items.find(i=>i.id===x.itemId);
      if(item)item.stock-=Number(x.qty||0);
    });

    // Update customer totals
    if(oldCustomer){
      oldCustomer.totalPurchase=Math.max(0,(Number(oldCustomer.totalPurchase)||0)-Number(old.grand||0));
      oldCustomer.due=Math.max(0,(Number(oldCustomer.due)||0)-Number(old.due||0));
    }

    if(customer){
      customer.name=name;
      customer.totalPurchase=(Number(customer.totalPurchase)||0)+t.grand;
      customer.due=(Number(customer.due)||0)+due;
    }

    // Update existing invoice, keeping its invoice number and date
    Object.assign(old,{
      customerId:customer?.id||"",
      customerName:name,
      mobile,
      customerState,
      poNumber,
      gstRates:{
        cgst:Number(db.settings.cgst||0),
        sgst:Number(db.settings.sgst||0),
        igst:Number(db.settings.igst||0)
      },
      items:structuredClone(bill),
      ...t,
      payment:pay,
      paymentData:structuredClone(payData),
      received,
      due,
      authorization:db.settings.authorization||"",
      digitalSignature:db.settings.digitalSignature||"",
      operator:op?.id||""
    });

    editingBillId=null;
    save();
    alert("Bill updated: "+old.invoice);
    printBill(old);
    newBill();
    refresh();
    return;
  }

  // SAVE NEW BILL
  let c=db.customers.find(x=>mobile&&x.mobile===mobile);

  if(mobile&&!c){
    c={
      id:uid("C"),
      name,
      mobile,
      totalPurchase:0,
      due:0
    };
    db.customers.push(c);
  }

  if(c){
    c.totalPurchase=(Number(c.totalPurchase)||0)+t.grand;
    c.due=(Number(c.due)||0)+due;
  }

  bill.forEach(x=>{
    let i=db.items.find(a=>a.id===x.itemId);
    if(i)i.stock-=Number(x.qty||0);
  });

  let b={
    id:uid("B"),
    invoice:$("billNo").textContent,
    date:new Date().toISOString(),
    customerId:c?.id||"",
    customerName:name,
    mobile,
    customerState,
    gstRates:{
      cgst:Number(db.settings.cgst||0),
      sgst:Number(db.settings.sgst||0),
      igst:Number(db.settings.igst||0)
    },
    poNumber,
    items:structuredClone(bill),
    ...t,
    payment:pay,
    paymentData:payData,
    received,
    due,
    authorization:db.settings.authorization||"",
    digitalSignature:db.settings.digitalSignature||"",
    operator:op?.id||""
  };

  db.bills.push(b);
  save();

  alert("Bill saved: "+b.invoice);
  printBill(b);
  newBill();
  refresh();
}
function billMarkup(b){
  const width=db.settings.printer||"58";
  const signUrl=new URL("./images/ajay-sign.png",location.href).href;

  const isKarnataka=String(
  b.customerState||"Karnataka"
).trim().toLowerCase()==="karnataka";

  const settingCGST=Number(b.gstRates?.cgst ?? db.settings.cgst ?? 0);
const settingSGST=Number(b.gstRates?.sgst ?? db.settings.sgst ?? 0);
const settingIGST=Number(b.gstRates?.igst ?? db.settings.igst ?? 0);
  const totalTaxable=(b.items||[]).reduce((sum,x)=>{
    const gross=Number(x.qty||0)*Number(x.rate||0);
    const discount=Math.min(gross,gross*Number(x.discount||0)/100);
    return sum+gross-discount;
  },0);

  const overallRatio=totalTaxable
    ?Math.max(0,(totalTaxable-Number(b.od||0))/totalTaxable)
    :1;

  const rows=(b.items||[]).map(x=>{
    const i=db.items.find(a=>a.id===x.itemId);

    const gross=Number(x.qty||0)*Number(x.rate||0);
    const discPct=Number(x.discount||0);
    const discAmt=Math.min(gross,gross*discPct/100);
    const taxable=gross-discAmt;

    let rate=Number(x.gst||0);
let cgstRate=0;
let sgstRate=0;
let igstRate=0;
let cgstAmt=0;
let sgstAmt=0;
let igstAmt=0;
let gstAmt=0;

if(isKarnataka){
  const totalRate=(settingCGST+settingSGST)>0
    ?settingCGST+settingSGST
    :rate;

  cgstRate=settingCGST>0?settingCGST:totalRate/2;
  sgstRate=settingSGST>0
  ?settingSGST
  :(settingCGST>0?settingCGST:totalRate/2);
  cgstAmt=taxable*cgstRate/100*overallRatio;
  sgstAmt=taxable*sgstRate/100*overallRatio;

  gstAmt=cgstAmt+sgstAmt;

}else{

  igstRate=settingIGST>0?settingIGST:rate;
  igstAmt=taxable*igstRate/100*overallRatio;
  gstAmt=igstAmt;

}

const total=taxable+gstAmt;
const amountInWords = (num) => {
  const a = ["","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"];
  const b = ["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];

  function words(n) {
    if (n < 20) return a[n];
    if (n < 100) return b[Math.floor(n/10)] + (n%10 ? " " + a[n%10] : "");
    if (n < 1000) return a[Math.floor(n/100)] + " Hundred" + (n%100 ? " " + words(n%100) : "");
    if (n < 100000) return words(Math.floor(n/1000)) + " Thousand" + (n%1000 ? " " + words(n%1000) : "");
    if (n < 10000000) return words(Math.floor(n/100000)) + " Lakh" + (n%100000 ? " " + words(n%100000) : "");
    return words(Math.floor(n/10000000)) + " Crore" + (n%10000000 ? " " + words(n%10000000) : "");
  }

  num = Math.round(Number(num) || 0);
  return "Rupees " + (num ? words(num) : "Zero") + " Only";
};
    return `<tr>
      <td class="item-name">
        <b>${esc(i?.name||"Item")}</b>
        <small>${esc(i?.modelName||"")}</small>
        <small>${esc(i?.barcode||"")}</small>
        <small>Del: ${esc(x.deliveryDate||"-")} | Guarantee: ${esc(x.guarantee||"-")}</small>
      </td>
      <td class="center">${x.qty}</td>
      <td class="right rate">${M(x.rate)}</td>
      <td class="center delivery">${esc(x.deliveryDate||"-")}</td>
      <td class="center guarantee">${esc(x.guarantee||"-")}</td>
      <td class="right disc">${discPct}%<small>${M(discAmt)}</small></td>
     <td class="right cgst">
  ${isKarnataka
    ?`CGST ${cgstRate}%<small>${M(cgstAmt)}</small>`
    :"-"}
</td>
<td class="right sgst">
  ${isKarnataka
    ?`SGST ${sgstRate}%<small>${M(sgstAmt)}</small>`
    :"-"}
</td> 
<td class="right">${M(total)}</td>
    </tr>`;
  }).join("");

  const discountTotal=Number(b.itemDiscount||0)+Number(b.od||0);
  const received=Number(b.received||0);
  const due=Number(b.due||0);
  const change=Math.max(0,received-Number(b.grand||0));
  function numberToWords(num){
    const ones=["","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"];
    const tens=["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];

    function words(n){
      if(n===0)return "";
      if(n<20)return ones[n];
      if(n<100)return tens[Math.floor(n/10)]+(n%10?" "+ones[n%10]:"");
      if(n<1000)return ones[Math.floor(n/100)]+" Hundred"+(n%100?" "+words(n%100):"");
      if(n<100000)return words(Math.floor(n/1000))+" Thousand"+(n%1000?" "+words(n%1000):"");
      if(n<10000000)return words(Math.floor(n/100000))+" Lakh"+(n%100000?" "+words(n%100000):"");
      return words(Math.floor(n/10000000))+" Crore"+(n%10000000?" "+words(n%10000000):"");
    }

    const value=Math.round(Number(num)||0);
    return "Rupees "+(value===0?"Zero":words(value))+" Only";
  }

  const amountWords=numberToWords(b.grand);
  const calculatedTax=Math.max(
  0,
  Number(b.grand||0)-Number(b.tax||0)-Number(b.round||0)
);

const printCGST=Number(b.cgst||0)>0
  ?Number(b.cgst)
  :(isKarnataka?calculatedTax/2:0);

const printSGST=Number(b.sgst||0)>0
  ?Number(b.sgst)
  :(isKarnataka?calculatedTax/2:0);

const printIGST=Number(b.igst||0)>0
  ?Number(b.igst)
  :(isKarnataka?0:calculatedTax);
  return `<div class="print-sheet print-${width}">
    <header class="print-header">
     <img class="print-logo" src="./images/intello-electric-logo.png" onerror="this.style.display='none'">
      <div class="shop-block">
        <h1>${esc(db.settings.shop||"AROMATIC POS")}</h1>
        ${db.settings.address?`<div>${esc(db.settings.address)}</div>`:""}
        ${db.settings.phone?`<div>Mobile: ${esc(db.settings.phone)}</div>`:""}
        ${db.settings.gstin?`<div>GSTIN: ${esc(db.settings.gstin)}</div>`:""}
      </div>
     <div class="invoice-badge">
      <b>TAX INVOICE</b>
    </div>
    </header>

    <div class="print-meta">
      <div><b>Bill No.</b><span>${esc(b.invoice)}</span></div>
      <div><b>Date & Time</b><span>${new Date(b.date).toLocaleString()}</span></div>
      
<div class="customer-info">
  <b>Customer</b>
  <span>${esc(b.customerName||"Walk-in Customer")}</span>
  <small>Mobile: ${esc(b.mobile||"-")}</small>
</div>

      <div><b>PO Number</b><span>${esc(b.poNumber||"-")}</span></div>
    </div>

    <table class="print-items">
      <thead>
        <tr>
          <th>Item</th>
          <th>Qty</th>
          <th class="rate">Rate</th>
          <th class="delivery">Delivery</th>
          <th class="guarantee">Guarantee</th>
          <th class="disc">Disc</th>
         <th class="cgst">CGST</th>
          <th class="sgst">SGST</th>
          <th>Amount</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="print-summary">
      <div class="summary-left">
        <div><b>Payment:</b> ${esc(b.payment||"Cash")}</div>
        ${b.paymentData?.ref?`<div><b>Reference:</b> ${esc(b.paymentData.ref)}</div>`:""}
        <div><b>Status:</b> ${due>0?"DUE":received>=Number(b.grand||0)?"PAID":"PARTIAL"}</div>
      </div>

      <div class="totals-box">
        <div><span>Subtotal</span><b>${M(b.sub)}</b></div>
        <div><span>Discount</span><b>-${M(discountTotal)}</b></div>
        <div><span>Taxable</span><b>${M(b.tax)}</b></div>
        <div><span>Round-off</span><b>${M(b.round)}</b></div>
       <div class="grand"><span>Grand Total</span><b>${M(b.grand)}</b></div>
<div style="font-size:9px;margin-top:6px;padding:5px 0;border-top:1px dotted #777;line-height:1.5;">
  <b>Amount in Words:</b> ${amountWords}
</div>
        <div><span>Received</span><b>${M(received)}</b></div>
        ${change>0?`<div><span>Change Return</span><b>${M(change)}</b></div>`:""}
        ${due>0?`<div class="due"><span>Balance / Due</span><b>${M(due)}</b></div>`:""}
      </div>
    </div>

    <div class="authorization-block">
      <div class="authorization-title">Authorization Signature</div>
      <img class="authorization-signature" src="${signUrl}" alt="Authorization Signature">
    </div>

<div style="margin-top:18px;padding-top:10px;border-top:1px solid #999;font-size:10px;line-height:1.5;page-break-inside:avoid;">
  <strong>IMPORTANT NOTES &amp; TERMS</strong>
  <ol style="padding-left:18px;margin:6px 0;">
    <li>Goods once sold will not be taken back or exchanged unless agreed by management.</li>
    <li>Warranty is subject to the manufacturer's terms and conditions.</li>
    <li>Please check the goods at the time of delivery.</li>
    <li>Payment once made is non-refundable unless applicable under company policy.</li>
    <li>Please keep this invoice for future reference and warranty claims.</li>
    <li>Any applicable warranty claim must be supported by this invoice.</li>
  </ol>
  <strong>Thank you for choosing INTELLO ELECTRIC!</strong>
  <p style="margin-top:5px;">This is a computer-generated invoice.</p>
</div>

    <footer class="print-footer">
      <b>Thank you for your business!</b>
      <span>Computer generated invoice</span>
    </footer>
  </div>`;
}

function printBill(b){
    let w=window.open("","_blank");
    if(!w)return alert("Allow popups");
    const width=["58","80","A4"].includes(String(db.settings.printer).toUpperCase())
  ?String(db.settings.printer).toUpperCase()
  :"58";

const pageSize=width==="A4"?"A4 portrait":width+"mm auto";
const paperWidth=width==="A4"?"210mm":width+"mm";
    w.document.write(`<!doctype html><html><head><meta charset="UTF-8"><title>${esc(b.invoice||"Invoice")}</title><style>
        *{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#111;font-family:Arial,Helvetica,sans-serif}.print-sheet{margin:0 auto;padding:10px}.print-header{display:flex;align-items:flex-start;gap:8px;border-bottom:2px solid #111;padding-bottom:8px;margin-bottom:8px}.print-logo{width:42px;height:42px;object-fit:contain}.shop-block{flex:1;text-align:center;font-size:10px;line-height:1.35}.shop-block h1{font-size:18px;margin:0 0 2px}.invoice-badge{display:flex;flex-direction:column;text-align:right;font-size:9px;white-space:nowrap}.invoice-badge b{font-size:10px}.print-meta{display:grid;grid-template-columns:1fr 1fr;gap:4px 8px;font-size:9px;margin-bottom:8px}.print-meta div{display:flex;flex-direction:column}.print-meta b{font-size:8px;text-transform:uppercase}.print-items{width:100%;border-collapse:collapse;font-size:9px}.print-items th{border-top:1px solid #111;border-bottom:1px solid #111;padding:4px 2px}.print-items td{border-bottom:1px dotted #777;padding:4px 2px;vertical-align:top}.authorization-block{text-align:right;margin-top:18px;padding-top:6px}.authorization-title{font-weight:bold;font-size:10px;text-transform:none;margin-bottom:3px}.authorization-signature{display:block;width:100px;height:auto;max-height:70px;object-fit:contain;margin:0 0 0 auto}.item-name{max-width:110px}.item-name small,.print-items td small{display:block;font-size:7px;color:#555}.center{text-align:center}.right{text-align:right}.print-summary{display:flex;justify-content:space-between;gap:10px;margin-top:8px;font-size:9px}.summary-left{flex:1;line-height:1.5}.totals-box{min-width:145px}.totals-box div{display:flex;justify-content:space-between;gap:12px;padding:2px 0}.totals-box .grand{border-top:2px solid #111;border-bottom:2px solid #111;font-size:12px;padding:5px 0;margin:3px 0}.totals-box .due{font-weight:bold}.print-footer{text-align:center;border-top:1px solid #111;margin-top:10px;padding-top:7px;font-size:9px}.print-footer span{display:block;font-size:7px;margin-top:2px}.print-58{width:58mm;padding:3mm;box-sizing:border-box}
.print-58 .rate,.print-58 .mrp,.print-58 .delivery,.print-58 .guarantee,.print-58 .disc,.print-58 .gst{display:none}
.print-58 .print-items th:first-child,.print-58 .print-items td:first-child{width:58%}
.print-58 .print-summary{display:block}
.print-58 .totals-box{margin-left:auto;width:100%}
.print-58 .print-header{display:block;text-align:center}
.print-58 .print-logo{display:block;margin:0 auto 3px}
.print-58 .invoice-badge{display:block;text-align:center;margin-top:3px}
.print-58 .print-meta{grid-template-columns:1fr 1fr}

.print-80{width:80mm;padding:3mm;box-sizing:border-box}
.print-80 .print-items{font-size:9px}
.print-80 .print-header{align-items:center}

.print-A4{
  width:210mm;
  min-height:297mm;
  padding:8mm;
  box-sizing:border-box;
  border:1px solid #111;
  font-size:11px;
}
html,body{
  width:${paperWidth};
  margin:0;
  padding:0;
}.print-A4 .shop-block h1{font-size:24px}.print-A4 .print-meta{font-size:11px;gap:7px 18px}.print-A4 .print-meta>div:nth-child(2),.print-A4 .print-meta>div:nth-child(4){text-align:right;align-items:flex-end}.print-A4 .print-items{font-size:11px}.print-A4 .print-items th,.print-A4 .print-items td{padding:7px 5px}.print-A4 .print-summary{font-size:11px}.print-A4 .totals-box{min-width:220px}.print-A4 .grand{font-size:15px}/* INTELLO ELECTRIC A4 TAX INVOICE DESIGN */
.print-A4{
  width:210mm;
  min-height:297mm;
  padding:8mm;
  border:1px solid #111;
  font-size:11px;
}

.print-A4 .print-header{
  border-bottom:2px solid #111;
  padding-bottom:8px;
  align-items:center;
}

.print-A4 .print-header{
  display:block;
  text-align:center;
}

.print-A4 .print-logo{
  display:block;
  width:130mm;
  height:32mm;
  object-fit:contain;
  margin:0 auto 3px;
}

.print-A4 .shop-block h1{
  display:none;
}

.print-A4 .shop-block h1{
  font-size:25px;
  font-weight:900;
}

.print-A4 .invoice-badge{
  display:block;
  width:100%;
  background:#111;
  color:#fff;
  text-align:center;
  padding:5px;
  margin-top:5px;
  font-size:12px;
}

.print-A4 .invoice-badge b{
  font-size:12px;
}

.print-A4 .print-meta{
  border:1px solid #111;
  padding:10px;
  margin-bottom:12px;
  grid-template-columns:1fr 1fr;
}

.print-A4 .print-items{
  border:1px solid #111;
  font-size:10px;
}

.print-A4 .print-items th,
.print-A4 .print-items td{
  border:1px solid #111;
  padding:8px 5px;
}

.print-A4 .print-summary{
  border:1px solid #111;
  padding:8px;
  align-items:flex-start;
}

.print-A4 .summary-left{
  font-size:10px;
}

.print-A4 .totals-box{
  border-left:1px solid #111;
  padding-left:10px;
}

.print-A4 .authorization-block{
  border-top:1px solid #111;
  padding-top:12px;
}

.print-A4 .print-footer{
  border-top:1px solid #111;
  padding-top:10px;
}@page{
  size:${pageSize};
  margin:0;
}.print-58{page-break-after:auto}@media print{body{margin:0}.print-sheet{box-shadow:none}}
    </style></head><body>${billMarkup(b)}</body></html>`);
    w.document.close();
    setTimeout(()=>w.print(),350);
}
 function printSalesReturn(id){
  const r=(db.salesReturns||[]).find(x=>x.id===id);
  if(!r)return alert("Sales Return not found.");

  const width=["58","80","A4"].includes(String(db.settings.printer).toUpperCase())
    ?String(db.settings.printer).toUpperCase()
    :"58";

  const w=window.open("","_blank");
  if(!w)return alert("Allow popups");

  const items=(r.items||[]).map((x,i)=>`
    <tr>
      <td>${i+1}. ${esc(x.name||"Item")}</td>
      <td class="center">${Number(x.qty||0)}</td>
      <td class="right">₹${Number(x.amount||0).toFixed(2)}</td>
    </tr>
  `).join("");

  w.document.write(`
    <!doctype html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>${esc(r.returnNo||"Sales Return")}</title>
      <style>
        *{box-sizing:border-box}
        body{font-family:Arial,sans-serif;color:#111;margin:0}
        .sheet{margin:auto;padding:10px}
        .header{text-align:center;border-bottom:2px solid #111;padding-bottom:8px}
        .header h2{margin:0 0 5px}
        .meta{font-size:11px;line-height:1.8;margin:10px 0}
        table{width:100%;border-collapse:collapse;font-size:11px}
        th,td{border:1px solid #111;padding:6px 4px}
        .center{text-align:center}
        .right{text-align:right}
        .total{text-align:right;font-size:15px;font-weight:bold;margin-top:12px}
        .footer{text-align:center;border-top:1px solid #111;margin-top:15px;padding-top:8px;font-size:10px}
        .print-58{width:58mm;padding:3mm}
        .print-80{width:80mm;padding:3mm}
        .print-A4{width:210mm;min-height:297mm;padding:8mm}
        .print-58 .meta{font-size:9px}
        .print-58 table{font-size:9px}
        .print-58 th,.print-58 td{padding:4px 2px}
        @page{size:${width==="A4"?"A4 portrait":width+"mm auto"};margin:0}
        @media print{body{margin:0}}
      </style>
    </head>
    <body>
      <div class="sheet print-${width}">
        <div class="header">
          <h2>${esc(db.settings.shop||"INTELLO ELECTRIC")}</h2>
          <div>${esc(db.settings.address||"")}</div>
          <div>${esc(db.settings.phone||"")}</div>
          <h3>SALES RETURN RECEIPT</h3>
          <b>${esc(r.returnNo||"-")}</b>
        </div>

        <div class="meta">
          <b>Original Invoice:</b> ${esc(r.invoice||"-")}<br>
          <b>Date:</b> ${new Date(r.date).toLocaleString("en-IN")}<br>
          <b>Customer:</b> ${esc(r.customerName||"Walk-in Customer")}<br>
          <b>Refund Method:</b> ${esc(r.refundMethod||"-")}<br>
          ${r.upiRef?`<b>UPI Reference:</b> ${esc(r.upiRef)}<br>`:""}
        </div>

        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Qty</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>${items}</tbody>
        </table>

        <div class="total">
          Refund Amount: ₹${Number(r.amount||0).toFixed(2)}
        </div>

        <div class="footer">
          Goods Return Receipt<br>
          Thank you!
        </div>
      </div>
    </body>
    </html>
  `);

  w.document.close();
  setTimeout(()=>w.print(),350);
}                                                                                                                                                                                                                                                                                                                
function previewBill(){if(!bill.length)return alert("Add items");let t=totals();printBill({invoice:$("billNo").textContent,date:new Date().toISOString(),customerName:$("billCustomerName").value||"Walk-in Customer",mobile:$("billCustomerMobile").value,items:bill,...t,payment:pay,received:+$("received").value||0,due:Math.max(0,t.grand-(+$("received").value||0))})}
function soldQty(itemId){return db.bills.reduce((sum,b)=>sum+(b.items||[]).reduce((s,x)=>s+(x.itemId===itemId?Number(x.qty||0):0),0),0)}
function itemTodaySale(itemId){let d=today();return db.bills.filter(b=>String(b.date||"").slice(0,10)===d).reduce((sum,b)=>sum+(b.items||[]).reduce((s,x)=>{if(x.itemId!==itemId)return s;let g=Number(x.qty||0)*Number(x.rate||0),disc=g*(Number(x.discount||0)/100),t=g-Math.min(g,disc);return s+t+t*Number(x.gst||0)/100},0),0)}
function dashboard(){let d=today(),bs=db.bills.filter(b=>String(b.date||"").slice(0,10)===d);$("dashSales").textContent=M(bs.reduce((a,b)=>a+Number(b.grand||0),0));$("dashBills").textContent=bs.length;$("dashItems").textContent=db.items.length;let totalStock=db.items.reduce((a,i)=>a+Number(i.stock||0),0),stockValue=db.items.reduce((a,i)=>a+Number(i.stock||0)*Number(i.salePrice||0),0);if($("dashStock"))$("dashStock").textContent=totalStock;if($("dashStockValue"))$("dashStockValue").textContent=M(stockValue);$("dashDue").textContent=M(db.customers.reduce((a,c)=>a+(+c.due||0),0));let low=db.items.filter(i=>Number(i.stock||0)<=Number(i.min||0));$("lowStock").innerHTML=low.length?low.map(i=>`<p class="low">⚠ ${esc(i.name)} — ${i.stock} ${i.unit}</p>`).join(""):"<p class='ok'>Stock OK</p>";if($("itemStockTable"))$("itemStockTable").innerHTML=db.items.length?db.items.map(i=>{const unit=String(i.unit||"pcs").trim();const opening=Number(i.openingStock??i.stock??0);const sold=soldQty(i.id);const current=Number(i.stock||0);return `<tr><td><b>${esc(i.name)}</b></td><td>${opening} ${esc(unit)}</td><td>${sold} ${esc(unit)}</td><td>${current} ${esc(unit)}</td><td>${M(itemTodaySale(i.id))}</td></tr>`}).join(""):'<tr><td colspan="5" class="empty">No items</td></tr>';$("recentBills").innerHTML=db.bills.slice(-10).reverse().map(b=>`<tr><td>${esc(b.invoice)}</td><td>${new Date(b.date).toLocaleString()}</td><td>${esc(b.customerName||"Walk-in")}</td><td>${M(b.grand)}</td><td>${esc(b.payment||"")}</td></tr>`).join("")}
function itemModal(id=""){let i=db.items.find(x=>x.id===id)||{name:"",modelName:"",barcode:"",unit:"pcs",purchase:0,salePrice:0,mrp:0,actualMrp:0,gst:db.settings.gst,stock:0,min:5,deliveryDate:"",guarantee:""};$("modalContent").innerHTML=`<h3>${id?"Edit":"Add"} Item</h3><div class="item-form-grid"><label><span>Item Name</span><input id="mn" placeholder="Example: VIVO Y75" value="${esc(i.name)}"></label><label><span>Model Name</span><input id="mmodel" placeholder="Example: Vivo Y75 4G" value="${esc(i.modelName)}"></label><label><span>Barcode / SKU</span><input id="mb" placeholder="Example: 88888888" value="${esc(i.barcode)}"></label><label>
  <span>Unit</span>
  <select id="mu">
    <option value="pcs" ${String(i.unit).toLowerCase()==="pcs"?"selected":""}>PCS</option>
    <option value="box" ${String(i.unit).toLowerCase()==="box"?"selected":""}>BOX</option>
    <option value="kg" ${String(i.unit).toLowerCase()==="kg"?"selected":""}>KG</option>
    <option value="meter" ${String(i.unit).toLowerCase()==="meter"?"selected":""}>METER</option>
    <option value="set" ${String(i.unit).toLowerCase()==="set"?"selected":""}>SET</option>
    <option value="unit" ${String(i.unit).toLowerCase()==="unit"?"selected":""}>UNIT</option>
  </select>
</label><label><span>Purchase Price</span><input id="mp" type="number" placeholder="Purchase price" value="${i.purchase}"></label><label><span>Selling Price</span><input id="ms" type="number" placeholder="Selling price" value="${i.salePrice}"></label><label><span>Actual MRP</span><input id="mactualmrp" type="number" placeholder="Actual MRP" value="${i.actualMrp??i.mrp??0}"></label><label><span>GST (%)</span><input id="mg" type="number" placeholder="Example: 5, 12, 18" value="${i.gst}"></label><label><span>Opening Stock</span><input id="mq" type="number" placeholder="Starting stock quantity" value="${i.stock}"></label><label><span>Low Stock Alert</span><input id="mi" type="number" placeholder="Example: 2" value="${i.min}"></label></div><br><button class="primary" onclick="saveItem('${id}')">Save Item</button>`;$("modal").classList.remove("hidden")}
function saveItem(id){let d={name:$("mn").value.trim(),modelName:$("mmodel").value.trim(),barcode:$("mb").value.trim(),unit:$("mu").value||"pcs",purchase:+$("mp").value||0,salePrice:+$("ms").value||0,mrp:+$("mactualmrp").value||0,actualMrp:+$("mactualmrp").value||0,gst:+$("mg").value||0,stock:+$("mq").value||0,openingStock:id?(db.items.find(x=>x.id===id)?.openingStock??db.items.find(x=>x.id===id)?.stock??(+$('mq').value||0)):(+$('mq').value||0),min:+$("mi").value||0};if(!d.name)return alert("Name required");if(id)Object.assign(db.items.find(x=>x.id===id),d);else db.items.push({id:uid("I"),...d});save();closeModal();refresh()}

function renderItems(){
  let q=($("itemSearch")?.value||"").toLowerCase();

  $("itemsBody").innerHTML=db.items
    .filter(i=>(i.name+" "+i.modelName+" "+i.barcode).toLowerCase().includes(q))
    .map(i=>`
      <tr>
        <td>${esc(i.name)}</td>
        <td>${esc(i.modelName||"-")}</td>
        <td>${esc(i.barcode)}</td>
        <td>${esc(i.unit)}</td>
        <td>${M(i.purchase)}</td>
        <td>${M(i.salePrice)}</td>
        <td>${M(i.actualMrp??i.mrp)}</td>
        <td>${i.gst}%</td>
        <td class="${i.stock<=i.min?'low':''}">${i.stock}</td>
        <td>
          <button onclick="itemModal('${i.id}')">Edit</button>
          <button onclick="deleteItem('${i.id}')">Delete</button>
        </td>
      </tr>
    `).join("");
}

function deleteItem(id){
  const item=db.items.find(i=>i.id===id);
  if(!item)return alert("Item not found");

  const usedInBills=db.bills.some(b=>
    (b.items||[]).some(x=>x.itemId===id)
  );

  const usedInPurchases=db.purchases.some(p=>p.itemId===id);

  if(usedInBills||usedInPurchases){
    return alert("This item has bill or purchase history. It cannot be deleted.");
  }

  if(Number(item.stock||0)>0){
    return alert("First make this item's stock zero before deleting.");
  }

  if(!confirm("Delete item: "+item.name+"?"))return;

  db.items=db.items.filter(i=>i.id!==id);
  save();
  refresh();

  alert("Item deleted successfully");
}
function populatePurchaseItems(){$("purchaseItem").innerHTML='<option value="">Select Item</option>'+db.items.map(i=>`<option value="${i.id}">${esc(i.name)}${i.modelName?" - "+esc(i.modelName):""}</option>`).join("")}
function deletePurchase(id){

  const p=db.purchases.find(x=>x.id===id);
  if(!p)return alert("Purchase not found");

  const item=db.items.find(x=>x.id===p.itemId);

  if(!item)return alert("Purchase item not found");

  if((p.payments||[]).length>0 || Number(p.paid||0)>0){
    return alert("This purchase has payment history. Cannot delete it.");
  }

  if(Number(item.stock||0)<Number(p.qty||0)){
    return alert("Insufficient stock to reverse this purchase. Cannot delete.");
  }

  if(!confirm("Delete this purchase record? Stock will also be adjusted."))return;

  item.stock=Number(item.stock||0)-Number(p.qty||0);

  db.purchases=db.purchases.filter(x=>x.id!==id);

  save();
  refresh();

  alert("Purchase deleted successfully.");
}
function editPurchase(id){

  const p=db.purchases.find(x=>x.id===id);
  if(!p)return alert("Purchase not found");

  editingPurchaseId=id;

  $("purchaseItem").value=p.itemId;
  $("purchaseQty").value=p.qty;
  $("purchasePrice").value=p.purchase;
  $("purchaseMrp").value=p.actualMrp||"";
  $("purchaseSupplier").value=p.supplier||"";
  $("purchaseBillNo").value=p.billNo||"";

  // Existing payment history will be preserved.
  // New payments can be added separately.
  $("purchasePaid").value=0;
  $("purchaseTransaction").value="";

  alert("Purchase loaded. Ab details edit karke Save Purchase dabaiye.");
}
function savePurchase(){

  let id=$("purchaseItem").value;
  let i=db.items.find(x=>x.id===id);
  let qty=Number($("purchaseQty").value||0);

  if(!i)return alert("Select item");
  if(qty<=0)return alert("Enter valid quantity");

  let price=Number($("purchasePrice").value||i.purchase||0);
  let mrp=Number($("purchaseMrp").value||i.actualMrp||i.mrp||0);

  let total=qty*price;
  let newPaid=Number($("purchasePaid").value||0);

  if(newPaid<0)return alert("Enter valid paid amount");

  let payment=null;

  if(newPaid>0){
    payment={
      id:uid("PP"),
      date:$("purchasePayDate").value
        ?new Date($("purchasePayDate").value+"T12:00:00").toISOString()
        :new Date().toISOString(),
      amount:newPaid,
      mode:$("purchasePayMode").value||"Cash",
      transaction:$("purchaseTransaction").value.trim()
    };
  }

  // EDIT EXISTING PURCHASE
  if(editingPurchaseId){

    let old=db.purchases.find(x=>x.id===editingPurchaseId);
    if(!old)return alert("Purchase not found");

    let oldPayments=old.payments||[];
    let alreadyPaid=oldPayments.length
      ?oldPayments.reduce((s,x)=>s+Number(x.amount||0),0)
      :Number(old.paid||0);

    let finalPaid=alreadyPaid+newPaid;

    if(finalPaid>total){
      return alert("Total paid amount cannot exceed purchase total.");
    }

    // Restore old purchase stock
    let oldItem=db.items.find(x=>x.id===old.itemId);
    if(oldItem){
      oldItem.stock=Number(oldItem.stock||0)-Number(old.qty||0);
    }

    // Add edited purchase stock
    i.stock=Number(i.stock||0)+qty;
    i.purchase=price;

    if(mrp){
      i.actualMrp=mrp;
      i.mrp=mrp;
    }

    if(payment)oldPayments.push(payment);

    Object.assign(old,{
      itemId:id,
      qty,
      unit:i.unit||"pcs",
      purchase:price,
      actualMrp:mrp,
      supplier:$("purchaseSupplier").value.trim(),
      billNo:$("purchaseBillNo").value.trim(),
      total,
      paid:finalPaid,
      due:total-finalPaid,
      payments:oldPayments
    });

    editingPurchaseId=null;

    save();

    $("purchaseQty").value="";
    $("purchaseSupplier").value="";
    $("purchaseBillNo").value="";
    $("purchasePaid").value="0";
    $("purchaseTransaction").value="";

    refresh();

    alert("Purchase updated successfully");

    if(payment)printPurchasePaymentSlip(old,payment);

    return;
  }

  // SAVE NEW PURCHASE
  if(newPaid>total){
    return alert("Paid amount cannot exceed total");
  }

  let p={
    id:uid("P"),
    date:new Date().toISOString(),
    itemId:id,
    qty,
    unit:i.unit||"pcs",
    purchase:price,
    actualMrp:mrp,
    supplier:$("purchaseSupplier").value.trim(),
    billNo:$("purchaseBillNo").value.trim(),
    total,
    paid:newPaid,
    due:total-newPaid,
    payments:payment?[payment]:[]
  };

  i.stock=Number(i.stock||0)+qty;
  i.purchase=price;

  if(mrp){
    i.actualMrp=mrp;
    i.mrp=mrp;
  }

  db.purchases.push(p);

  save();

  $("purchaseQty").value="";
  $("purchaseSupplier").value="";
  $("purchaseBillNo").value="";
  $("purchasePaid").value="0";
  $("purchaseTransaction").value="";

  refresh();

  alert("Purchase saved successfully");

  if(payment)printPurchasePaymentSlip(p,payment);
}
function renderPurchases(){

  $("purchaseBody").innerHTML=(db.purchases||[])
    .slice().reverse().map(p=>{

      let i=db.items.find(x=>x.id===p.itemId);
      let total=Number(p.total??(p.qty*p.purchase));
      let paid=Number(p.paid||0);
      let due=Number(p.due??(total-paid));

      return `<tr>
        <td>${new Date(p.date).toLocaleDateString()}</td>
        <td>${esc(i?.name||"Item")}</td>
        <td>${esc(p.supplier||"-")}</td>
        <td>${esc(p.billNo||"-")}</td>
        <td>${p.qty} ${esc(p.unit||i?.unit||"pcs")}</td>
        <td>${M(p.purchase)}</td>
        <td>${M(total)}</td>
        <td>${M(paid)}</td>
        <td>${M(due)}</td>
        <td>${due<=0?"Paid":paid>0?"Partial":"Unpaid"}</td>
        <td>${M(p.actualMrp)}</td>
        <td>
          <button onclick="editPurchase('${p.id}')">Edit</button>
          <button class="danger-btn" onclick="deletePurchase('${p.id}')">Delete</button>
          <button onclick="addPurchasePayment('${p.id}')">Add Payment</button>
          <button onclick="printLastPurchaseSlip('${p.id}')">Print Slip</button>
        </td>
      </tr>`;

    }).join("")||'<tr><td colspan="12" class="empty">No purchase records</td></tr>';

}
function editPurchasePayment(purchaseId,paymentId){

  const p=db.purchases.find(x=>x.id===purchaseId);
  if(!p)return alert("Purchase not found");

  const payment=(p.payments||[]).find(x=>x.id===paymentId);
  if(!payment)return alert("Payment not found");

  const oldAmount=Number(payment.amount||0);
  const newAmount=Number(prompt("Edit payment amount:",oldAmount));

  if(!Number.isFinite(newAmount)||newAmount<=0){
    return alert("Enter valid payment amount");
  }

  const total=Number(p.total??(p.qty*p.purchase));
  const paid=Number(p.paid||0);
  const dueBefore=total-paid;

  if(newAmount-oldAmount>dueBefore){
    return alert("Payment cannot exceed purchase total");
  }

  const mode=prompt("Payment Mode:",payment.mode||"Cash");
  if(!mode)return;

  const transaction=prompt("Transaction ID:",payment.transaction||"");
  if(transaction===null)return;

  payment.amount=newAmount;
  payment.mode=mode.trim();
  payment.transaction=transaction.trim();

  p.paid=paid-oldAmount+newAmount;
  p.due=total-p.paid;

  save();
  refresh();

  alert("Supplier payment updated successfully");
}


function deletePurchasePayment(purchaseId,paymentId){

  const p=db.purchases.find(x=>x.id===purchaseId);
  if(!p)return alert("Purchase not found");

  const payment=(p.payments||[]).find(x=>x.id===paymentId);
  if(!payment)return alert("Payment not found");

  if(!confirm("Delete this supplier payment receipt?"))return;

  p.paid=Math.max(0,Number(p.paid||0)-Number(payment.amount||0));

  p.payments=p.payments.filter(x=>x.id!==paymentId);

  const total=Number(p.total??(p.qty*p.purchase));
  p.due=total-p.paid;

  save();
  refresh();

  alert("Supplier payment deleted successfully");
}
function addPurchasePayment(id){

  const p=db.purchases.find(x=>x.id===id);

  if(!p)return alert("Purchase not found");

  const total=Number(p.total??(p.qty*p.purchase));
  const paid=Number(p.paid||0);
  const due=Number(p.due??(total-paid));

  if(due<=0)return alert("This purchase is already fully paid");

  const amount=Number(prompt("Enter payment amount. Due: "+M(due),""));

  if(!Number.isFinite(amount)||amount<=0){
    return alert("Enter valid payment amount");
  }

  if(amount>due){
    return alert("Payment cannot be greater than due amount");
  }

  const mode=prompt("Payment Mode: Cash, UPI or Bank","Cash");

  if(!mode)return;

  const transaction=prompt("Transaction ID (Optional)","")||"";

  const payment={
    id:uid("PP"),
    date:new Date().toISOString(),
    amount,
    mode:mode.trim(),
    transaction:transaction.trim()
  };

  if(!Array.isArray(p.payments))p.payments=[];

  p.payments.push(payment);

  p.paid=paid+amount;
  p.due=total-p.paid;

  save();
  refresh();

  alert("Supplier payment saved successfully");

  printPurchasePaymentSlip(p,payment);

}
function renderPurchasePayments(){

  const rows=[];

  (db.purchases||[]).forEach(p=>{
    const item=db.items.find(x=>x.id===p.itemId);

    (p.payments||[]).forEach(payment=>{
      rows.push({p,payment,item});
    });
  });

  $("purchasePaymentsBody").innerHTML=rows
    .reverse()
    .map(({p,payment,item})=>`
      <tr>
        <td>${new Date(payment.date).toLocaleDateString()}</td>
        <td>${esc(p.supplier||"-")}</td>
        <td>${esc(p.billNo||"-")}</td>
        <td>${esc(item?.name||"Item")}</td>
        <td>${M(payment.amount)}</td>
        <td>${esc(payment.mode||"-")}</td>
        <td>${esc(payment.transaction||"-")}</td>
        <td>
          <button onclick="editPurchasePayment('${p.id}','${payment.id}')">Edit</button>
          <button class="danger-btn" onclick="deletePurchasePayment('${p.id}','${payment.id}')">Delete</button>
          <button onclick="printPurchasePaymentSlip(
            db.purchases.find(x=>x.id==='${p.id}'),
            db.purchases.find(x=>x.id==='${p.id}').payments.find(x=>x.id==='${payment.id}')
          )">Print</button>
        </td>
      </tr>
    `).join("")||
    '<tr><td colspan="8" class="empty">No payment records</td></tr>';
}
function printPurchasePaymentSlip(p,payment){

  if(!p||!payment)return alert("Payment record not found");

  const item=db.items.find(x=>x.id===p.itemId);

  const shop=db.settings.shop||"AROMATIC POS";
  const address=db.settings.address||"";
  const phone=db.settings.phone||"";

  // Saved printer setting
  const printer=String(db.settings.printer||"58").toUpperCase();

  const width=["58","80","A4"].includes(printer)?printer:"58";

  const pageSize=width==="A4"?"A4 portrait":width+"mm auto";
  const paperWidth=width==="A4"?"210mm":width+"mm";
  const padding=width==="A4"?"14mm":"3mm";

  const win=window.open("","_blank");

  if(!win)return alert("Please allow pop-ups to print");

  win.document.write(`
    <!doctype html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>Supplier Payment Slip</title>

      <style>
        *{box-sizing:border-box}

        @page{
          size:${pageSize};
          margin:0;
        }

        html,body{
          margin:0;
          padding:0;
          width:${paperWidth};
          background:#fff;
          color:#111;
          font-family:Arial,sans-serif;
        }

        .slip{
          width:100%;
          padding:${padding};
          margin:0 auto;
          border:1px solid #ddd;
        }

        h2{
          text-align:center;
          font-size:${width==="A4"?"23px":"16px"};
          margin:0 0 5px;
          overflow-wrap:anywhere;
        }

        .shop-info{
          text-align:center;
          font-size:${width==="A4"?"12px":"10px"};
          line-height:1.5;
        }

        h3{
          text-align:center;
          font-size:${width==="A4"?"16px":"12px"};
          margin:14px 0;
        }

        hr{
          border:0;
          border-top:1px dashed #888;
          margin:12px 0;
        }

        table{
          width:100%;
          border-collapse:collapse;
          table-layout:fixed;
          font-size:${width==="A4"?"12px":"10px"};
        }

        td{
          padding:${width==="A4"?"9px 5px":"6px 2px"};
          border-bottom:1px solid #eee;
          overflow-wrap:anywhere;
          vertical-align:top;
        }

        td:first-child{
          width:43%;
        }

        td:last-child{
          text-align:right;
          font-weight:bold;
        }

        .amount{
          font-size:${width==="A4"?"18px":"14px"};
          font-weight:bold;
        }

        .footer{
          text-align:center;
          margin-top:20px;
          font-size:${width==="A4"?"12px":"10px"};
        }

        @media print{
          html,body{
            width:${paperWidth};
            margin:0;
            padding:0;
          }

          .slip{
            border:0;
          }
        }
      </style>
    </head>

    <body>

      <div class="slip">

        <h2>${esc(shop)}</h2>

        <div class="shop-info">
          ${address?`<div>${esc(address)}</div>`:""}
          ${phone?`<div>Mobile: ${esc(phone)}</div>`:""}
          ${db.settings.gstin?`<div>GSTIN: ${esc(db.settings.gstin)}</div>`:""}
        </div>

        <hr>

        <h3>SUPPLIER PAYMENT RECEIPT</h3>

        <table>
          <tr>
            <td>Receipt ID</td>
            <td>${esc(payment.id)}</td>
          </tr>

          <tr>
            <td>Date</td>
            <td>${new Date(payment.date).toLocaleString()}</td>
          </tr>

          <tr>
            <td>Supplier</td>
            <td>${esc(p.supplier||"-")}</td>
          </tr>

          <tr>
            <td>Purchase Bill No.</td>
            <td>${esc(p.billNo||"-")}</td>
          </tr>

          <tr>
            <td>Item</td>
            <td>${esc(item?.name||"Item")}</td>
          </tr>

          <tr>
            <td>Quantity</td>
            <td>${esc(p.qty)}</td>
          </tr>

          <tr>
            <td>Payment Mode</td>
            <td>${esc(payment.mode||"-")}</td>
          </tr>

          <tr>
            <td>Transaction ID</td>
            <td>${esc(payment.transaction||"-")}</td>
          </tr>

          <tr>
            <td class="amount">Amount Paid</td>
            <td class="amount">${M(payment.amount)}</td>
          </tr>
        </table>

        <div class="footer">
          <p>Supplier payment record</p>
          <p>Thank you</p>
        </div>

      </div>

      <script>
        window.onload=()=>setTimeout(()=>window.print(),300);
      <\/script>

    </body>
    </html>
  `);

  win.document.close();
}
function printLastPurchaseSlip(id){

  const p=db.purchases.find(x=>x.id===id);

  if(!p)return alert("Purchase not found");

  const payments=p.payments||[];

  if(!payments.length){
    return alert("No payment record available");
  }

  const payment=payments[payments.length-1];

  printPurchasePaymentSlip(p,payment);
}
function customerModal(id=""){let c=db.customers.find(x=>x.id===id)||{name:"",mobile:"",address:""};$("modalContent").innerHTML=`<h3>Customer</h3><div class="form-grid"><input id="cn" placeholder="Name" value="${esc(c.name)}"><input id="cm" placeholder="Mobile" value="${esc(c.mobile)}"><input id="ca" placeholder="Address" value="${esc(c.address)}"></div><br><button class="primary" onclick="saveCustomer('${id}')">Save</button>`;$("modal").classList.remove("hidden")}
function saveCustomer(id){let d={name:$("cn").value.trim(),mobile:$("cm").value.trim(),address:$("ca").value};if(!d.name)return alert("Name required");if(id)Object.assign(db.customers.find(x=>x.id===id),d);else db.customers.push({id:uid("C"),...d,totalPurchase:0,due:0});save();closeModal();refresh()}
function renderCustomers(){
  let q=($("customerSearch")?.value||"").toLowerCase();

  $("customersBody").innerHTML=db.customers
    .filter(c=>(c.name+c.mobile).toLowerCase().includes(q))
    .map(c=>`
      <tr>
        <td>${esc(c.name)}</td>
        <td>${esc(c.mobile)}</td>
        <td>${M(c.totalPurchase)}</td>
        <td>${M(c.due)}</td>
        <td>
          <button onclick="customerModal('${c.id}')">Edit</button>
          <button class="danger-btn" onclick="deleteCustomer('${c.id}')">Delete</button>
        </td>
      </tr>
    `).join("");
}
function renderSalesReturnInvoices(){
  const select=$("returnInvoiceSelect");
  if(!select)return;

  const current=select.value;

  select.innerHTML='<option value="">Select Original Invoice</option>';

  (db.bills||[]).slice().reverse().forEach(b=>{
    const option=document.createElement("option");
    option.value=b.id;
    option.textContent=
      `${b.invoice} - ${b.customerName||"Walk-in Customer"} - ${M(b.grand)}`;
    select.appendChild(option);
  });

  if(current&&db.bills.some(b=>b.id===current)){
    select.value=current;
  }
}
function renderSelectedSalesReturn(){
  const billId=$("returnInvoiceSelect")?.value;
  const details=$("returnBillDetails");
  const body=$("returnItemsBody");
  const total=$("returnGrandTotal");

  if(!details||!body||!total)return;

  const b=db.bills.find(x=>x.id===billId);

  if(!b){
    details.innerHTML="";
    body.innerHTML="";
    total.textContent="₹0.00";
    return;
  }

  const previous=(db.salesReturns||[])
    .filter(r=>r.billId===b.id);

  details.innerHTML=`
    <p><b>Invoice:</b> ${esc(b.invoice)}</p>
    <p><b>Customer:</b> ${esc(b.customerName||"Walk-in Customer")}</p>
    <p><b>Mobile:</b> ${esc(b.mobile||"-")}</p>
    <p><b>Date:</b> ${new Date(b.date).toLocaleDateString("en-IN")}</p>
  `;

  const totalTaxable=(b.items||[]).reduce((sum,x)=>{
    const gross=Number(x.qty||0)*Number(x.rate||0);
    const discount=Math.min(gross,gross*Number(x.discount||0)/100);
    return sum+gross-discount;
  },0);

  const overallRatio=totalTaxable
    ?Math.max(0,(totalTaxable-Number(b.od||0))/totalTaxable)
    :1;

  body.innerHTML=(b.items||[]).map((x,index)=>{
    const item=db.items.find(i=>i.id===x.itemId);

    const returned=previous.reduce((sum,r)=>{
      return sum+(r.items||[])
        .filter(y=>y.itemId===x.itemId)
        .reduce((n,y)=>n+Number(y.qty||0),0);
    },0);

    const remaining=Math.max(0,Number(x.qty||0)-returned);

    const gross=Number(x.qty||0)*Number(x.rate||0);
    const discount=Math.min(gross,gross*Number(x.discount||0)/100);
    const taxable=gross-discount;

    const state=String(b.customerState||"Karnataka")
      .trim().toLowerCase();

    const rates=b.gstRates||{};
    const itemGST=Number(x.gst||0);

    let gstRate=0;

    if(state==="karnataka"){
      gstRate=(Number(rates.cgst||0)+Number(rates.sgst||0))||itemGST;
    }else{
      gstRate=Number(rates.igst||0)||itemGST;
    }

    const itemTotal=taxable*overallRatio*(1+gstRate/100);
    const unitAmount=Number(x.qty)>0
      ?itemTotal/Number(x.qty)
      :0;

    return `
      <tr>
        <td>${esc(item?.name||"Item")}</td>
        <td>${Number(x.qty||0)}</td>
        <td>${returned}</td>
        <td>
          <input
            type="number"
            class="return-qty"
            data-index="${index}"
            data-remaining="${remaining}"
            data-unit-amount="${unitAmount}"
            min="0"
            max="${remaining}"
            step="1"
            value="0"
            oninput="calculateSalesReturnTotal()"
            style="width:65px"
          >
        </td>
        <td class="return-line-amount">₹0.00</td>
      </tr>
    `;
  }).join("");

  calculateSalesReturnTotal();
}

function calculateSalesReturnTotal(){
  let total=0;

  document.querySelectorAll(".return-qty").forEach(input=>{
    const qty=Number(input.value||0);
    const remaining=Number(input.dataset.remaining||0);
    const unit=Number(input.dataset.unitAmount||0);

    if(qty<0||qty>remaining||!Number.isInteger(qty)){
      input.style.borderColor="red";
    }else{
      input.style.borderColor="";
    }

    const amount=qty>=0&&qty<=remaining&&Number.isInteger(qty)
      ?qty*unit
      :0;

    total+=amount;

    const cell=input.closest("tr")?.querySelector(".return-line-amount");
    if(cell)cell.textContent="₹"+amount.toFixed(2);
  });

  $("returnGrandTotal").textContent="₹"+total.toFixed(2);
} 
function calculateSalesReturnTotal(){
  // aapka existing code
}

// YAHAN SE NAYA CODE PASTE KAREIN
function renderSalesReturns(){
  const body=$("salesReturnsBody");
  if(!body)return;

  const rows=(db.salesReturns||[]).slice().reverse();

  body.innerHTML=rows.map(r=>`
    <tr>
      <td>${esc(r.returnNo||"-")}</td>
      <td>${new Date(r.date).toLocaleDateString("en-IN")}</td>
      <td>${esc(r.invoice||"-")}</td>
      <td>${esc(r.customerName||"Walk-in Customer")}</td>
      <td>₹${Number(r.amount||0).toFixed(2)}</td>
      <td>${esc(r.refundMethod||"-")}</td>
      <td>
        <button class="secondary" onclick="printSalesReturn('${r.id}')">Print</button>
        <button class="danger-btn" onclick="deleteSalesReturn('${r.id}')">Delete</button>
      </td>
    </tr>
  `).join("")||`
    <tr><td colspan="7" class="empty">No sales returns found</td></tr>
  `;
}function deleteSalesReturn(id){
  const r=(db.salesReturns||[]).find(x=>x.id===id);
  if(!r)return alert("Sales Return not found.");

  if(!confirm("Are you sure you want to delete this Sales Return? Stock and due will be reversed.")){
    return;
  }

  // Check stock before reversing
  for(const x of (r.items||[])){
    const item=db.items.find(i=>i.id===x.itemId);

    if(!item){
      return alert("Item not found. Return cannot be deleted.");
    }

    if(Number(item.stock||0)<Number(x.qty||0)){
      return alert("Insufficient stock to reverse this return. Delete cancelled.");
    }
  }

  // Reverse returned stock
  (r.items||[]).forEach(x=>{
    const item=db.items.find(i=>i.id===x.itemId);
    item.stock=Number(item.stock||0)-Number(x.qty||0);
  });

  // Reverse customer due adjustment
  if(r.refundMethod==="Due Adjustment"&&Number(r.dueAdjusted||0)>0){
    const customer=db.customers.find(c=>c.id===r.customerId);

    if(customer){
      customer.due=Number(customer.due||0)+Number(r.dueAdjusted||0);
    }
  }

  db.salesReturns=db.salesReturns.filter(x=>x.id!==id);

  save();
  refresh();

  alert("Sales Return deleted successfully.");
}function renderSelectedSalesReturn(){
  const billId=$("returnInvoiceSelect")?.value;
  const details=$("returnBillDetails");
  const body=$("returnItemsBody");
  const total=$("returnGrandTotal");

  if(!details||!body||!total)return;

  const b=db.bills.find(x=>x.id===billId);

  if(!b){
    details.innerHTML="";
    body.innerHTML="";
    total.textContent="₹0.00";
    return;
  }

  const previous=(db.salesReturns||[])
    .filter(r=>r.billId===b.id);

  details.innerHTML=`
    <p><b>Invoice:</b> ${esc(b.invoice)}</p>
    <p><b>Customer:</b> ${esc(b.customerName||"Walk-in Customer")}</p>
    <p><b>Mobile:</b> ${esc(b.mobile||"-")}</p>
    <p><b>Date:</b> ${new Date(b.date).toLocaleDateString("en-IN")}</p>
  `;

  const totalTaxable=(b.items||[]).reduce((sum,x)=>{
    const gross=Number(x.qty||0)*Number(x.rate||0);
    const discount=Math.min(gross,gross*Number(x.discount||0)/100);
    return sum+gross-discount;
  },0);

  const overallRatio=totalTaxable
    ?Math.max(0,(totalTaxable-Number(b.od||0))/totalTaxable)
    :1;

  body.innerHTML=(b.items||[]).map((x,index)=>{
    const item=db.items.find(i=>i.id===x.itemId);

    const returned=previous.reduce((sum,r)=>{
      return sum+(r.items||[])
        .filter(y=>y.itemId===x.itemId)
        .reduce((n,y)=>n+Number(y.qty||0),0);
    },0);

    const remaining=Math.max(0,Number(x.qty||0)-returned);

    const gross=Number(x.qty||0)*Number(x.rate||0);
    const discount=Math.min(gross,gross*Number(x.discount||0)/100);
    const taxable=gross-discount;

    const state=String(b.customerState||"Karnataka")
      .trim().toLowerCase();

    const rates=b.gstRates||{};
    const itemGST=Number(x.gst||0);

    let gstRate=0;

    if(state==="karnataka"){
      gstRate=(Number(rates.cgst||0)+Number(rates.sgst||0))||itemGST;
    }else{
      gstRate=Number(rates.igst||0)||itemGST;
    }

    const itemTotal=taxable*overallRatio*(1+gstRate/100);
    const unitAmount=Number(x.qty)>0
      ?itemTotal/Number(x.qty)
      :0;

    return `
      <tr>
        <td>${esc(item?.name||"Item")}</td>
        <td>${Number(x.qty||0)}</td>
        <td>${returned}</td>
        <td>
          <input
            type="number"
            class="return-qty"
            data-index="${index}"
            data-remaining="${remaining}"
            data-unit-amount="${unitAmount}"
            min="0"
            max="${remaining}"
            step="1"
            value="0"
            oninput="calculateSalesReturnTotal()"
            style="width:65px"
          >
        </td>
        <td class="return-line-amount">₹0.00</td>
      </tr>
    `;
  }).join("");

  calculateSalesReturnTotal();
}

function calculateSalesReturnTotal(){
  let total=0;

  document.querySelectorAll(".return-qty").forEach(input=>{
    const qty=Number(input.value||0);
    const remaining=Number(input.dataset.remaining||0);
    const unit=Number(input.dataset.unitAmount||0);

    if(qty<0||qty>remaining||!Number.isInteger(qty)){
      input.style.borderColor="red";
    }else{
      input.style.borderColor="";
    }

    const amount=qty>=0&&qty<=remaining&&Number.isInteger(qty)
      ?qty*unit
      :0;

    total+=amount;

    const cell=input.closest("tr")?.querySelector(".return-line-amount");
    if(cell)cell.textContent="₹"+amount.toFixed(2);
  });

  $("returnGrandTotal").textContent="₹"+total.toFixed(2);
} 
                                                                                                                                                                                                                                                                                                                 
function renderBills(){
  const body=$("billsBody");
  if(!body)return;

  const q=($("billSearch")?.value||"").toLowerCase();

  const rows=(db.bills||[])
    .filter(b=>
      String(b.invoice||"").toLowerCase().includes(q)||
      String(b.customerName||"").toLowerCase().includes(q)||
      String(b.mobile||"").toLowerCase().includes(q)
    )
    .slice()
    .reverse();

  body.innerHTML=rows.map(b=>`
    <tr>
      <td>${esc(b.invoice||"-")}</td>
      <td>${new Date(b.date).toLocaleDateString("en-IN")}</td>
      <td>${esc(b.customerName||"Walk-in Customer")}</td>
      <td>${esc(b.mobile||"-")}</td>
      <td>${M(b.grand)}</td>
      <td>${M(b.received)}</td>
      <td>${M(b.due)}</td>
      <td>${esc(b.payment||"-")}</td>
      <td>
        <button class="secondary"
  onclick="printBill(db.bills.find(x=>x.id==='${b.id}'))">
  Print
</button>

<button class="secondary"
  onclick="editBill('${b.id}')">
  Edit
</button>

<button class="danger-btn"
  onclick="deleteBill('${b.id}')">
  Delete
</button>
      </td>
    </tr>
  `).join("")||`
    <tr><td colspan="9" class="empty">No bills found</td></tr>
  `;
}
function deleteCustomerPayment(id){

  const b=db.bills.find(x=>x.id===id);
  if(!b)return alert("Payment record not found");

  if(!confirm("Delete this payment receipt? Received amount will be added back to customer due."))return;

  const amount=Number(b.received||0);

  if(amount<=0)return alert("No payment amount to delete.");

  const customer=db.customers.find(c=>c.id===b.customerId);

  if(customer){
    customer.totalPurchase=Math.max(0,Number(customer.totalPurchase||0)-Number(b.grand||0));
    customer.due=Number(customer.due||0)+amount;
  }

  b.received=0;
  b.due=Number(b.grand||0);
  b.payment="Credit";
  b.paymentData={};

  save();
  refresh();

  alert("Customer payment receipt deleted.");
}
function renderCustomerPayments(){

  const body=$("customerPaymentsBody");
  if(!body)return;

  const rows=(db.bills||[])
    .filter(b=>Number(b.received||0)>0)
    .slice()
    .reverse();

  body.innerHTML=rows.map(b=>`
    <tr>
      <td>${new Date(b.date).toLocaleString()}</td>
      <td>${esc(b.invoice||"-")}</td>
      <td>${esc(b.customerName||"Walk-in Customer")}</td>
      <td>${esc(b.mobile||"-")}</td>
      <td>${M(b.received)}</td>
      <td>${esc(b.payment||"-")}</td>
      <td>
        <button onclick="editBill('${b.id}')">Edit</button>
        <button class="danger-btn" onclick="deleteCustomerPayment('${b.id}')">Delete</button>
        <button onclick="printCustomerPaymentSlip('${b.id}')">Print</button>
      </td>
    </tr>
  `).join("")||`
    <tr><td colspan="7" class="empty">No customer payment records</td></tr>
  `;
}
function printCustomerPaymentSlip(id){
  const b=(db.bills||[]).find(x=>x.id===id);

  if(!b)return alert("Payment record not found");
    const width=["58","80","A4"].includes(String(db.settings.printer||"58").toUpperCase())
    ?String(db.settings.printer||"58").toUpperCase()
    :"58";

  const pageSize=width==="A4"?"A4 portrait":width+"mm auto";
  const paperWidth=width==="A4"?"210mm":width+"mm";
  const padding=width==="A4"?"14mm":"3mm";
  const w=window.open("","_blank");
  if(!w)return alert("Please allow popups to print receipt");

  const details=b.payment==="Multiple" && b.paymentData
    ? Object.entries(b.paymentData)
        .filter(([k,v])=>k!=="ref" && Number(v)>0)
        .map(([k,v])=>`${esc(k)}: ${M(v)}`)
        .join("<br>")
    : "";

  w.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>Payment Receipt</title>
      <style>
        @page{size:${pageSize};margin:0}

html,body{
  width:${paperWidth};
  margin:0;
  padding:0;
}

body{
  font-family:Arial,sans-serif;
  color:#111;
}

.receipt{
  width:100%;
  max-width:none;
  margin:0;
  border:0;
  padding:${padding};
}
        h2,h3,p{text-align:center;margin:8px 0}
        .line{border-top:1px dashed #555;margin:12px 0}
        .row{display:flex;justify-content:space-between;margin:9px 0}
        .left{text-align:left}
        @media print{button{display:none}}
      </style>
    </head>
    <body>
      <div class="receipt">
        <h2>${esc(db.settings.shop||"AROMATIC POS")}</h2>
        <h3>PAYMENT RECEIPT</h3>
        <div class="line"></div>

        <p class="left"><b>Date:</b> ${new Date(b.date).toLocaleString()}</p>
        <p class="left"><b>Invoice No:</b> ${esc(b.invoice||"-")}</p>
        <p class="left"><b>Customer:</b> ${esc(b.customerName||"Walk-in Customer")}</p>
        <p class="left"><b>Mobile:</b> ${esc(b.mobile||"-")}</p>

        <div class="line"></div>

        <div class="row"><span>Bill Total</span><b>${M(b.grand)}</b></div>
        <div class="row"><span>Amount Received</span><b>${M(b.received)}</b></div>
        <div class="row"><span>Payment Mode</span><b>${esc(b.payment||"-")}</b></div>

        ${details?`<p class="left">${details}</p>`:""}

        ${b.paymentData?.ref?`<p class="left"><b>Transaction Ref:</b> ${esc(b.paymentData.ref)}</p>`:""}

        <div class="row"><span>Balance Due</span><b>${M(b.due)}</b></div>

        <div class="line"></div>
        <p>Thank you!</p>
      </div>

      <script>
        window.onload=()=>setTimeout(()=>window.print(),300);
      <\/script>
    </body>
    </html>
  `);

  w.document.close();
}
function renderDues(){$("duesBody").innerHTML=db.customers.filter(c=>c.due>0).map(c=>`<tr><td>${esc(c.name)}</td><td>${esc(c.mobile)}</td><td>${M(c.due)}</td><td><button onclick="receiveDue('${c.id}')">Receive</button></td></tr>`).join("")||'<tr><td colspan="4">No due</td></tr>'}function receiveDue(id){let c=db.customers.find(x=>x.id===id),a=+(prompt(`Due ${M(c.due)}. Amount received:`)||0);if(a>0){c.due=Math.max(0,c.due-a);db.duePayments.push({date:new Date().toISOString(),customerId:id,amount:a});save();refresh()}}
function reports(){
  let f=$("reportFrom").value,
      t=$("reportTo").value,
      bs=db.bills.filter(b=>b.date.slice(0,10)>=f&&b.date.slice(0,10)<=t),
      sales=bs.reduce((a,b)=>a+b.grand,0),
      gst=bs.reduce((a,b)=>a+b.gst,0),
      disc=bs.reduce((a,b)=>a+Number(b.itemDiscount||0)+Number(b.od||0),0),
      profit=bs.reduce((s,b)=>s+b.items.reduce((z,x)=>{
        let i=db.items.find(y=>y.id===x.itemId);
        return z+x.qty*(x.rate-(i?.purchase||0))-(x.discount||0)
      },0),0);

  let pm={Cash:0,UPI:0,Card:0,Credit:0,Multiple:0};
  bs.forEach(b=>pm[b.payment]=(pm[b.payment]||0)+b.grand);

  let map={};
  bs.forEach(b=>b.items.forEach(x=>{
    let i=db.items.find(y=>y.id===x.itemId);
    map[i?.name||"Item"]=(map[i?.name||"Item"]||0)+x.qty
  }));
  let top=Object.entries(map).sort((a,b)=>b[1]-a[1]);

  $("reportResult").innerHTML=`
    <div class="report-summary-grid">
      <div class="report-stat">
        <span>Sales</span>
        <strong>${M(sales)}</strong>
      </div>
      <div class="report-stat">
        <span>Bills</span>
        <strong>${bs.length}</strong>
      </div>
      <div class="report-stat">
        <span>GST</span>
        <strong>${M(gst)}</strong>
      </div>
      <div class="report-stat">
        <span>Profit</span>
        <strong>${M(profit)}</strong>
      </div>
    </div>

    <div class="report-panel">
      <div class="report-panel-title">Payment Summary</div>
      <div class="payment-report-grid">
        <div><span>Cash</span><strong>${M(pm.Cash)}</strong></div>
        <div><span>UPI</span><strong>${M(pm.UPI)}</strong></div>
        <div><span>Card</span><strong>${M(pm.Card)}</strong></div>
        <div><span>Due</span><strong>${M(pm.Credit)}</strong></div>
        <div><span>Multiple</span><strong>${M(pm.Multiple)}</strong></div>
      </div>
      <div class="discount-report-row">
        <span>Total Discount</span>
        <strong>${M(disc)}</strong>
      </div>
    </div>

    <div class="report-panel">
      <div class="report-panel-title">Item-wise / Top Selling</div>
      <div class="report-table-wrap">
        <table class="report-table">
          <thead><tr><th>Item</th><th class="num">Qty</th></tr></thead>
          <tbody>
            ${top.map(x=>`<tr><td>${esc(x[0])}</td><td class="num">${x[1]}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="report-panel">
      <div class="report-panel-title">Stock Report</div>
      <div class="report-table-wrap">
        <table class="report-table">
          <thead>
            <tr><th>Item</th><th class="num">Stock</th><th class="num">Cost Value</th><th class="status-col">Status</th></tr>
          </thead>
          <tbody>
            ${db.items.map(i=>`
              <tr>
                <td>${esc(i.name)}</td>
                <td class="num">${i.stock}</td>
                <td class="num">${M(i.stock*i.purchase)}</td>
                <td class="status-col"><span class="${i.stock<=i.min?"stock-low":"stock-ok"}">${i.stock<=i.min?"LOW":"OK"}</span></td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>
    </div>`;
}
function printReport(){
  let w=window.open("","_blank");
  let shop=db.settings?.shop||"AROMATIC POS";
  let from=$("reportFrom").value||"";
  let to=$("reportTo").value||"";
  w.document.write(`<!doctype html>
<html>
<head>
<meta charset="UTF-8">
<title>${esc(shop)} - Sales Report</title>
<style>
*{box-sizing:border-box}
body{font-family:Arial,Helvetica,sans-serif;margin:0;padding:24px;color:#111827;background:#fff;font-size:12px}
.report-print{max-width:900px;margin:auto}
.report-head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111827;padding-bottom:12px;margin-bottom:16px}
.report-head h1{font-size:22px;margin:0 0 4px}
.report-head .sub{color:#6b7280;font-size:11px}
.report-head .period{text-align:right;font-size:11px;line-height:1.7}
.report-summary-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px}
.report-stat{border:1px solid #d1d5db;border-radius:8px;padding:11px;background:#f9fafb}
.report-stat span{display:block;color:#6b7280;font-size:10px;margin-bottom:5px}
.report-stat strong{font-size:16px}
.report-panel{border:1px solid #d1d5db;border-radius:8px;margin-bottom:14px;overflow:hidden}
.report-panel-title{font-weight:700;font-size:13px;padding:10px 12px;background:#f3f4f6;border-bottom:1px solid #d1d5db}
.payment-report-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:0}
.payment-report-grid>div{padding:10px 12px;border-right:1px solid #e5e7eb}
.payment-report-grid>div:last-child{border-right:0}
.payment-report-grid span{display:block;color:#6b7280;font-size:10px;margin-bottom:4px}
.payment-report-grid strong{font-size:12px}
.discount-report-row{display:flex;justify-content:space-between;border-top:1px solid #e5e7eb;padding:10px 12px;font-weight:600}
.report-table{width:100%;border-collapse:collapse}
.report-table th,.report-table td{padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:left}
.report-table th{background:#f9fafb;font-size:10px;text-transform:uppercase}
.report-table tr:last-child td{border-bottom:0}
.report-table .num{text-align:right;white-space:nowrap}
.status-col{text-align:center!important}
.stock-ok,.stock-low{font-weight:700}
.report-foot{text-align:center;color:#6b7280;font-size:10px;margin-top:18px}
@media print{body{padding:0}.report-print{max-width:none}.report-panel{break-inside:avoid}.report-stat{background:#fff}}
@media(max-width:650px){.report-summary-grid{grid-template-columns:repeat(2,1fr)}.payment-report-grid{grid-template-columns:repeat(2,1fr)}.payment-report-grid>div{border-right:0;border-bottom:1px solid #e5e7eb}.report-head{display:block}.report-head .period{text-align:left;margin-top:8px}}
</style>
</head>
<body>
<div class="report-print">
  <div class="report-head">
    <div>
      <h1>${esc(shop)}</h1>
      <div class="sub">Sales & Stock Report</div>
    </div>
    <div class="period"><b>Report Period</b><br>${esc(from)} to ${esc(to)}<br>Generated: ${new Date().toLocaleString()}</div>
  </div>
  ${$("reportResult").innerHTML}
  <div class="report-foot">Computer generated report</div>
</div>
</body></html>`);
  w.document.close();
  setTimeout(()=>w.print(),300);
}
function renderSettings(){
  let s=db.settings;

  $("setShop").value=s.shop||"";
  $("setAddress").value=s.address||"";
  $("setPhone").value=s.phone||"";
  $("setGSTIN").value=s.gstin||"";
  $("setUPI").value=s.upi||"";
  $("setPrefix").value=s.prefix||"INV";
  $("setCurrency").value=s.currency||"₹";

  $("setCGST").value=s.cgst??0;
  $("setSGST").value=s.sgst??0;
  $("setIGST").value=s.igst??0;

  $("printerWidth").value=s.printer||"58";

  $("operators").innerHTML=db.operators.map(o=>
    `<p>${esc(o.name)} (${esc(o.id)}) — ${esc(o.role)}</p>`
  ).join("");
}function saveSettings(){
  Object.assign(db.settings,{
    shop:$("setShop").value||"INTELLO ELECTRIC",
    address:$("setAddress").value,
    phone:$("setPhone").value,
    gstin:$("setGSTIN").value,
    upi:$("setUPI").value,
    prefix:$("setPrefix").value||"INV",
    currency:$("setCurrency").value||"₹",
    cgst:+$("setCGST").value||0,
    sgst:+$("setSGST").value||0,
    igst:+$("setIGST").value||0
  });
  save();
  refresh();
  alert("Settings saved");
}

function savePrinter(){
  db.settings.printer=$("printerWidth").value;
  save();
  alert("Printer setting saved");
}function addOperator(){let id=$("opId").value.trim(),name=$("opName").value.trim(),pin=$("opPin").value.trim();if(!id||!name||!pin)return alert("Fill operator fields");db.operators.push({id,name,pin,role:$("opRole").value});save();renderSettings()}function importLoginBackup(e){let file=e.target.files?.[0];if(!file)return;let r=new FileReader();r.onload=()=>{try{let x=JSON.parse(r.result);if(!x.items||!x.bills)throw 0;if(confirm("Import this backup into this browser? Current local data will be replaced.")){db=normalizeDB(x)||db;save();alert("Backup imported successfully. Please login again.");location.reload()}}catch(_){alert("Invalid backup file")}};r.readAsText(file);e.target.value=""}function exportBackup(){let a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(db,null,2)],{type:"application/json"}));a.download=`AROMATIC_POS_Backup_${today()}.json`;a.click()}function importBackup(e){let r=new FileReader();r.onload=()=>{try{let x=JSON.parse(r.result);if(!x.items||!x.bills)throw 0;if(confirm("Restore this backup?")){db=x;save();refresh();alert("Restored")}}catch(_){alert("Invalid backup")}};r.readAsText(e.target.files[0])}function wipe(){if(op?.role!=="Admin")return alert("Admin only");if(confirm("Delete ALL data?")){localStorage.removeItem(K);sessionStorage.clear();location.reload()}}function closeModal(){$("modal").classList.add("hidden")}
document.addEventListener("DOMContentLoaded",()=>{load();const savedToken=sessionStorage.cloudToken;if(savedToken&&sessionStorage.op){cloudToken=savedToken;cloudRequest("/api/pos/data").then(latest=>{cloudVersion=latest.version;const local=normalizeDB(db),localHasData=hasLocalPOSData(local);cloudApplying=true;db=localHasData?mergeCloudDB(latest.data,local):(normalizeDB(latest.data)||db);op=db.operators.find(o=>String(o.id)===String(sessionStorage.op))||{id:sessionStorage.op,name:sessionStorage.op,role:"Operator"};cloudApplying=false;cloudReady=true;localStorage.setItem(K,JSON.stringify(db));localStorage.setItem(K+"_backup",JSON.stringify(db));$("loginScreen").classList.add("hidden");$("app").classList.remove("hidden");$("operatorDisplay").textContent=`${op.name} (${op.role})`;refresh();newBill();if(localHasData){cloudDirty=true;syncCloud()}startCloudPolling()}).catch(()=>{sessionStorage.removeItem("cloudToken");sessionStorage.removeItem("op");$("loginUser").value="";$("loginPass").value=""})}else{$("loginUser").value="";$("loginPass").value=""}});
window.__AROMATIC_SCRIPT_LOADED__=true;
/* =========================================================
   BACKUP & EXPORT FUNCTIONS
========================================================= */

function exportRowsToExcel(filename, sheets) {
  if (typeof XLSX === "undefined") {
    alert("Excel library load nahi hui. Internet connection check karein.");
    return;
  }

  const wb = XLSX.utils.book_new();

  Object.entries(sheets).forEach(([name, rows]) => {
    const data = Array.isArray(rows) ? rows : [];
    const ws = XLSX.utils.json_to_sheet(
      data.length ? data : [{ Message: "No records" }]
    );
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
  });

  XLSX.writeFile(wb, filename);
}

/* FULL EXCEL BACKUP */

function exportFullExcelBackup() {
  exportRowsToExcel(`AROMATIC_POS_Full_Backup_${today()}.xlsx`, {
    Items: db.items,
    Bills: db.bills.map(b => ({
      ...b,
      items: JSON.stringify(b.items || []),
      paymentData: JSON.stringify(b.paymentData || {})
    })),
    Customers: db.customers,
    Purchases: db.purchases.map(p => ({
      ...p,
      payments: JSON.stringify(p.payments || [])
    })),
    DuePayments: db.duePayments,
    Operators: db.operators,
    Settings: Object.entries(db.settings || {}).map(([Setting, Value]) => ({
      Setting, Value
    }))
  });
}

/* FULL PDF BACKUP */

function exportFullPdfBackup() {
  const sections = [
    ["Items & Stock", db.items],
    ["Bills / Sales", db.bills],
    ["Customers", db.customers],
    ["Purchases", db.purchases],
    ["Due Payments", db.duePayments],
    ["Operators", db.operators.map(o => ({
      id: o.id,
      name: o.name,
      role: o.role
    }))],
    ["Business Settings", db.settings]
  ];

  printBackupDocument("Full Business Backup", sections);
}

/* ITEMS & STOCK EXCEL */

function exportItemsExcel() {
  exportRowsToExcel(`AROMATIC_POS_Items_Stock_${today()}.xlsx`, {
    Items: db.items.map(i => ({
      ID: i.id,
      Name: i.name,
      Model: i.modelName,
      Barcode: i.barcode,
      Unit: i.unit,
      PurchasePrice: i.purchase,
      SellingPrice: i.salePrice,
      MRP: i.actualMrp ?? i.mrp,
      GST: i.gst,
      OpeningStock: i.openingStock,
      CurrentStock: i.stock,
      MinimumStock: i.min
    }))
  });
}

/* SALES & BILLS EXCEL */

function exportBillsExcel() {
  exportRowsToExcel(`AROMATIC_POS_Sales_Bills_${today()}.xlsx`, {
    Bills: db.bills.map(b => ({
      Invoice: b.invoice,
      Date: b.date,
      Customer: b.customerName,
      Mobile: b.mobile,
      PO_Number: b.poNumber,
      Subtotal: b.sub,
      Discount: Number(b.itemDiscount || 0) + Number(b.od || 0),
      Taxable: b.tax,
      GST: b.gst,
      RoundOff: b.round,
      GrandTotal: b.grand,
      PaymentMode: b.payment,
      Received: b.received,
      Due: b.due,
      Operator: b.operator,
      Items: JSON.stringify(b.items || [])
    }))
  });
}

/* CUSTOMERS EXCEL */

function exportCustomersExcel() {
  exportRowsToExcel(`AROMATIC_POS_Customers_${today()}.xlsx`, {
    Customers: db.customers
  });
}

/* PURCHASES & SUPPLIER PAYMENTS EXCEL */

function exportPurchasesExcel() {
  exportRowsToExcel(`AROMATIC_POS_Purchases_${today()}.xlsx`, {
    Purchases: db.purchases.map(p => ({
      Date: p.date,
      PurchaseID: p.id,
      Item: db.items.find(i => i.id === p.itemId)?.name || "Item",
      Supplier: p.supplier,
      SupplierBillNo: p.billNo,
      Quantity: p.qty,
      PurchasePrice: p.purchase,
      Total: p.total,
      Paid: p.paid,
      Due: p.due,
      Payments: JSON.stringify(p.payments || [])
    })),

    SupplierPayments: db.purchases.flatMap(p =>
      (p.payments || []).map(x => ({
        PurchaseID: p.id,
        Supplier: p.supplier,
        Date: x.date,
        Amount: x.amount,
        Mode: x.mode,
        Transaction: x.transaction
      }))
    )
  });
}

/* GST REPORT EXCEL */

function exportGSTReport() {
  exportRowsToExcel(`INTELLO_ELECTRIC_GST_Report_${today()}.xlsx`, {
    GST_Summary: db.bills.map(b => ({
      Invoice: b.invoice,
      Date: b.date,
      Customer: b.customerName,
      Mobile: b.mobile,
      CustomerState: b.customerState || "Karnataka",
      TaxableValue: b.tax,
      CGST: Number(b.cgst || 0),
      SGST: Number(b.sgst || 0),
      IGST: Number(b.igst || 0),
      TotalGST: b.gst,
      GrandTotal: b.grand
    })),

    GST_Rate_Wise: (() => {
      const map = {};

      db.bills.forEach(b => {
        const state = b.customerState || "Karnataka";

        const settingCGST = Number(
          b.gstRates?.cgst ?? db.settings.cgst ?? 0
        );
        const settingSGST = Number(
          b.gstRates?.sgst ?? db.settings.sgst ?? 0
        );
        const settingIGST = Number(
          b.gstRates?.igst ?? db.settings.igst ?? 0
        );

        const totalTaxable = (b.items || []).reduce((sum, x) => {
          const gross = Number(x.qty || 0) * Number(x.rate || 0);
          const discount = Math.min(
            gross,
            gross * Number(x.discount || 0) / 100
          );
          return sum + gross - discount;
        }, 0);

        const overallRatio = totalTaxable
          ? Math.max(0, (totalTaxable - Number(b.od || 0)) / totalTaxable)
          : 1;

        (b.items || []).forEach(x => {
          const gross = Number(x.qty || 0) * Number(x.rate || 0);
          const discount = Math.min(
            gross,
            gross * Number(x.discount || 0) / 100
          );
          const taxable = (gross - discount) * overallRatio;

          let cgstRate = 0;
          let sgstRate = 0;
          let igstRate = 0;

          if (state === "Karnataka") {
            if (settingCGST > 0 || settingSGST > 0) {
              cgstRate = settingCGST;
              sgstRate = settingSGST;
            } else {
              cgstRate = Number(x.gst || 0) / 2;
              sgstRate = Number(x.gst || 0) / 2;
            }
          } else {
            igstRate = settingIGST > 0
              ? settingIGST
              : Number(x.gst || 0);
          }

          const rate = cgstRate + sgstRate + igstRate;

          if (!map[rate]) {
            map[rate] = {
              GST_Rate: rate,
              TaxableValue: 0,
              CGST: 0,
              SGST: 0,
              IGST: 0
            };
          }

          map[rate].TaxableValue += taxable;
          map[rate].CGST += taxable * cgstRate / 100;
          map[rate].SGST += taxable * sgstRate / 100;
          map[rate].IGST += taxable * igstRate / 100;
        });
      });

      return Object.values(map);
    })()
  });
}/* DAILY REPORT PDF */

function exportDailyReport() {
  const d = today();

  const bills = db.bills.filter(
    b => String(b.date || "").slice(0, 10) === d
  );

  printSalesReportDocument(
    `Daily Sales Report - ${d}`,
    bills,
    d,
    d
  );
}

/* MONTHLY REPORT PDF */

function exportMonthlyReport() {
  const d = new Date();

  const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  const to = today();

  const bills = db.bills.filter(b => {
    const date = String(b.date || "").slice(0, 10);
    return date >= from && date <= to;
  });

  printSalesReportDocument(
    `Monthly Sales Report - ${from} to ${to}`,
    bills,
    from,
    to
  );
}

/* SALES REPORT DOCUMENT */

function printSalesReportDocument(title, bills, from, to) {
  const sales = bills.reduce((s, b) => s + Number(b.grand || 0), 0);
  const gst = bills.reduce((s, b) => s + Number(b.gst || 0), 0);
  const discount = bills.reduce(
    (s, b) => s + Number(b.itemDiscount || 0) + Number(b.od || 0),
    0
  );

  const rows = bills.map(b => `
    <tr>
      <td>${esc(b.invoice || "")}</td>
      <td>${esc(String(b.date || "").replace("T", " ").slice(0, 19))}</td>
      <td>${esc(b.customerName || "Walk-in")}</td>
      <td>${esc(b.payment || "")}</td>
      <td>${Number(b.tax || 0).toFixed(2)}</td>
      <td>${Number(b.gst || 0).toFixed(2)}</td>
      <td>${Number(b.grand || 0).toFixed(2)}</td>
      <td>${Number(b.due || 0).toFixed(2)}</td>
    </tr>
  `).join("");

  openPrintableDocument(title, `
    <p><b>Period:</b> ${esc(from)} to ${esc(to)}</p>

    <div class="summary">
      <div><b>Total Bills</b><strong>${bills.length}</strong></div>
      <div><b>Sales</b><strong>${M(sales)}</strong></div>
      <div><b>GST</b><strong>${M(gst)}</strong></div>
      <div><b>Discount</b><strong>${M(discount)}</strong></div>
    </div>

    <table>
      <thead>
        <tr>
          <th>Invoice</th>
          <th>Date</th>
          <th>Customer</th>
          <th>Payment</th>
          <th>Taxable</th>
          <th>GST</th>
          <th>Total</th>
          <th>Due</th>
        </tr>
      </thead>
      <tbody>
        ${rows || '<tr><td colspan="8">No sales in this period</td></tr>'}
      </tbody>
    </table>
  `);
}

/* FULL BACKUP PDF TABLES */


function printBackupDocument(title, sections) {
  const body = sections.map(([heading, records]) => {
    const list = Array.isArray(records) ? records : [records || {}];

    // Purchase payment history ko alag table mein dikhana
  
if (heading === "Bills / Sales") {
  const billRows = list.map(b => {
    const billDate = b.date
      ? new Date(b.date).toLocaleDateString("en-IN")
      : "";

    return `
      <tr>
        <td>${esc(b.invoice || "")}</td>
        <td>${esc(billDate)}</td>
        <td>${esc(b.customerName || "")}</td>
        <td>${esc(b.mobile || "")}</td>
        <td>${esc(b.sub ?? 0)}</td>
        <td>${esc(b.itemDiscount ?? 0)}</td>
        <td>${esc(b.gst ?? 0)}</td>
        <td>${esc(b.grand ?? 0)}</td>
        <td>${esc(b.received ?? 0)}</td>
        <td>${esc(b.due ?? 0)}</td>
      </tr>
    `;
  }).join("");

  const itemRows = list.flatMap(b =>
    (Array.isArray(b.items) ? b.items : []).map(item => {
      const product = db.items.find(x => x.id === item.itemId);

      return `
        <tr>
          <td>${esc(b.invoice || "")}</td>
          <td>${esc(product?.name || "Unknown Item")}</td>
          <td>${esc(product?.modelName || "")}</td>
          <td>${esc(item.qty ?? 0)}</td>
          <td>${esc(item.rate ?? 0)}</td>
          <td>${esc(item.discount ?? 0)}%</td>
          <td>${esc(item.gst ?? 0)}%</td>
          <td>${esc(item.deliveryDate || "")}</td>
          <td>${esc(item.guarantee || "")}</td>
        </tr>
      `;
    })
  ).join("");

  return `
    <h2>Bills / Sales Summary</h2>
    <table>
      <thead>
        <tr>
          <th>Invoice</th><th>Date</th><th>Customer</th>
          <th>Mobile</th><th>Subtotal</th><th>Discount</th>
          <th>GST</th><th>Grand Total</th>
          <th>Received</th><th>Due</th>
        </tr>
      </thead>
      <tbody>
        ${billRows || `<tr><td colspan="10">No records</td></tr>`}
      </tbody>
    </table>

    <h2>Invoice Item Details</h2>
    <table>
      <thead>
        <tr>
          <th>Invoice</th><th>Item</th><th>Model</th>
          <th>Qty</th><th>Rate</th><th>Discount</th>
          <th>GST</th><th>Delivery Date</th><th>Guarantee</th>
        </tr>
      </thead>
      <tbody>
        ${itemRows || `<tr><td colspan="9">No item records</td></tr>`}
      </tbody>
    </table>
  `;
}
if (heading === "Due Payments") {
  const dueBills = db.bills.filter(b => Number(b.due || 0) > 0);

  const dueRows = dueBills.map(b => `
    <tr>
      <td>${esc(b.invoice || "")}</td>
      <td>${esc(b.date ? new Date(b.date).toLocaleDateString("en-IN") : "")}</td>
      <td>${esc(b.customerName || "")}</td>
      <td>${esc(b.mobile || "")}</td>
      <td>${esc(b.grand ?? 0)}</td>
      <td>${esc(b.received ?? 0)}</td>
      <td>${esc(b.due ?? 0)}</td>
    </tr>
  `).join("");

  const totalDue = dueBills.reduce(
    (sum, b) => sum + Number(b.due || 0), 0
  );

  return `
    <h2>Customer Outstanding Due</h2>
    <table>
      <thead>
        <tr>
          <th>Invoice</th>
          <th>Date</th>
          <th>Customer</th>
          <th>Mobile</th>
          <th>Total</th>
          <th>Received</th>
          <th>Balance Due</th>
        </tr>
      </thead>
      <tbody>
        ${dueRows || `<tr><td colspan="7">No outstanding due</td></tr>`}
      </tbody>
      <tfoot>
        <tr>
          <th colspan="6">Total Outstanding</th>
          <th>${esc(totalDue.toFixed(2))}</th>
        </tr>
      </tfoot>
    </table>
<h2>Supplier Outstanding Due</h2>

<table>
  <thead>
    <tr>
      <th>Date</th>
      <th>Supplier</th>
      <th>Bill No.</th>
      <th>Qty</th>
      <th>Total</th>
      <th>Paid</th>
      <th>Balance Due</th>
    </tr>
  </thead>
  <tbody>
    ${(Array.isArray(db.purchases) ? db.purchases : [])
      .filter(p => Number(p.due || 0) > 0)
      .map(p => `
        <tr>
          <td>${esc(p.date || "")}</td>
          <td>${esc(p.supplier || "")}</td>
          <td>${esc(p.billNo || "")}</td>
          <td>${esc(p.qty ?? "")}</td>
          <td>${esc(p.total ?? 0)}</td>
          <td>${esc(p.paid ?? 0)}</td>
          <td>${esc(p.due ?? 0)}</td>
        </tr>
      `).join("") || `<tr><td colspan="7">No supplier due</td></tr>`}
  </tbody>
</table>
    <h2>Due Payment History</h2>
    <p>Customer se receive kiye gaye due payments ka record:</p>
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Customer ID</th>
          <th>Amount Received</th>
        </tr>
      </thead>
      <tbody>
        ${(Array.isArray(db.duePayments) ? db.duePayments : []).map(p => `
          <tr>
            <td>${esc(p.date || "")}</td>
            <td>${esc(p.customerId || "")}</td>
            <td>${esc(p.amount ?? 0)}</td>
          </tr>
        `).join("") || `<tr><td colspan="3">No payment history</td></tr>`}
      </tbody>
    </table>
  `;
}
    if (heading === "Purchases") {
      const purchaseRows = list.map(p => `
        <tr>
          <td>${esc(p.date || "")}</td>
          <td>${esc(p.supplier || "")}</td>
          <td>${esc(p.billNo || "")}</td>
          <td>${esc(p.qty ?? "")}</td>
          <td>${esc(p.purchase ?? "")}</td>
          <td>${esc(p.total ?? "")}</td>
          <td>${esc(p.paid ?? "")}</td>
          <td>${esc(p.due ?? "")}</td>
        </tr>
      `).join("");

      const paymentRows = list.flatMap(p =>
        (Array.isArray(p.payments) ? p.payments : []).map(pay => `
          <tr>
            <td>${esc(p.supplier || "")}</td>
            <td>${esc(p.billNo || "")}</td>
            <td>${esc(pay.date || "")}</td>
            <td>${esc(pay.amount ?? "")}</td>
            <td>${esc(pay.mode || "")}</td>
            <td>${esc(pay.transaction || "")}</td>
          </tr>
        `)
      ).join("");

      return `
        <h2>Purchases</h2>
        <table>
          <thead>
            <tr>
              <th>Date</th><th>Supplier</th><th>Bill No.</th>
              <th>Qty</th><th>Purchase</th><th>Total</th>
              <th>Paid</th><th>Due</th>
            </tr>
          </thead>
          <tbody>
            ${purchaseRows || `<tr><td colspan="8">No records</td></tr>`}
          </tbody>
        </table>

        <h2>Supplier Payment History</h2>
        <table>
          <thead>
            <tr>
              <th>Supplier</th><th>Bill No.</th><th>Payment Date</th>
              <th>Amount</th><th>Mode</th><th>Transaction ID</th>
            </tr>
          </thead>
          <tbody>
            ${paymentRows || `<tr><td colspan="6">No payment records</td></tr>`}
          </tbody>
        </table>
      `;
    }

    const keys = [
      ...new Set(
        list.flatMap(x =>
          x && typeof x === "object" ? Object.keys(x) : ["Value"]
        )
      )
    ];

    const rows = list.map(item => `
      <tr>
        ${keys.map(k => {
          let value = item && typeof item === "object" ? item[k] : item;

          if (value && typeof value === "object") {
            value = JSON.stringify(value);
          }

          return `<td>${esc(value ?? "")}</td>`;
        }).join("")}
      </tr>
    `).join("");

    return `
      <h2>${esc(heading)}</h2>
      <table>
        <thead>
          <tr>${keys.map(k => `<th>${esc(k)}</th>`).join("")}</tr>
        </thead>
        <tbody>
          ${rows || `<tr><td colspan="${Math.max(keys.length, 1)}">No records</td></tr>`}
        </tbody>
      </table>
    `;
  }).join("");

  openPrintableDocument(title, body);
}


/* COMMON PDF PRINT WINDOW */

function openPrintableDocument(title, body) {
  const w = window.open("", "_blank");

  if (!w) {
    return alert("PDF banane ke liye popup allow karein.");
  }

  w.document.write(`
    <!doctype html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>${esc(title)}</title>

      <style>
        body {
          font-family: Arial, sans-serif;
          color: #111;
          margin: 22px;
          font-size: 11px;
        }

        h1 { font-size: 20px; margin: 0 0 8px; }
        h2 { font-size: 14px; margin: 22px 0 7px; }

        p { margin: 6px 0 14px; }

        table {
          width: 100%;
          border-collapse: collapse;
          margin: 8px 0 18px;
        }

        th, td {
          border: 1px solid #bbb;
          padding: 5px;
          text-align: left;
          vertical-align: top;
          overflow-wrap: anywhere;
        }

        th { background: #eee; }

        .summary {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 8px;
          margin: 14px 0;
        }

        .summary div {
          border: 1px solid #bbb;
          padding: 9px;
        }

        .summary strong {
          display: block;
          margin-top: 5px;
          font-size: 14px;
        }

        @media print {
          body { margin: 10mm; }
          tr { break-inside: avoid; }
        }
      </style>
    </head>

    <body>
      <h1>${esc(db.settings.shop || "AROMATIC POS")}</h1>
      <h2>${esc(title)}</h2>
      <p>Generated: ${new Date().toLocaleString()}</p>

      ${body}

      <script>
        window.onload = () => setTimeout(() => window.print(), 250);
      <\/script>
    </body>
    </html>
  `);

  w.document.close();
}

/* =====================================================
   INTELLO ELECTRIC - GOOGLE DRIVE BACKUP
===================================================== */

const GOOGLE_DRIVE_CLIENT_ID =
"787574399575-3tkrhkmk1vla22apqdrr33kc60qgjvk1.apps.googleusercontent.com";

let googleDriveToken = "";
let googleDriveTokenExpiry = 0;
let googleDriveTokenClient = null;

function setDriveStatus(message) {
  const el = document.getElementById("driveStatus");
  if (el) el.textContent = "Google Drive: " + message;
}

function loadGoogleIdentity() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) {
      resolve();
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.onload = resolve;
    script.onerror = () =>
      reject(new Error("Google Sign-In library load nahi hui."));
    document.head.appendChild(script);
  });
}

async function getGoogleDriveToken() {
  if (googleDriveToken && Date.now() < googleDriveTokenExpiry) {
    return googleDriveToken;
  }

  await loadGoogleIdentity();

  return new Promise((resolve, reject) => {
    googleDriveTokenClient =
      google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_DRIVE_CLIENT_ID,
        scope: "https://www.googleapis.com/auth/drive.file",

        callback: (response) => {
          if (response.error || !response.access_token) {
            reject(new Error(
              response.error_description ||
              response.error ||
              "Google authorization failed."
            ));
            return;
          }

          googleDriveToken = response.access_token;
          googleDriveTokenExpiry =
            Date.now() + (Number(response.expires_in || 3600) - 60) * 1000;

          resolve(googleDriveToken);
        },

        error_callback: (error) => {
          reject(new Error(
            error.message || "Google login popup error."
          ));
        }
      });

    googleDriveTokenClient.requestAccessToken();
  });
}

/* CONNECT GOOGLE DRIVE */

async function checkGoogleDriveStatus() {
  try {
    const response = await fetch(
      "https://intello-electric-backend.onrender.com/api/drive/status",
      { cache: "no-store" }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error("Status check failed");
    }

    if (result.connected) {
      setDriveStatus("Connected: " + result.email);
      return true;
    }

    setDriveStatus("Not Connected");
    return false;

  } catch (error) {
    setDriveStatus("Status check failed");
    return false;
  }
}

async function connectGoogleDrive() {
  setDriveStatus("Checking connection...");

  const connected = await checkGoogleDriveStatus();

  if (connected) {
    alert("Google Drive already connected!");
  } else {
    alert("Google Drive connected nahi hai. Admin se connection check karein.");
  }
}
/* BACKUP TO GOOGLE DRIVE */

async function backupToGoogleDrive() {
  if (!confirm("Current Billing data ka backup Google Drive mein save karein?")) {
    return;
  }

  try {
    setDriveStatus("Creating backup...");

    const token = await getGoogleDriveToken();

    const date = new Date()
      .toISOString()
      .replace(/[:.]/g, "-");

    const filename = `INTELLO_ELECTRIC_Backup_${date}.json`;

    const metadata = {
      name: filename,
      mimeType: "application/json"
    };

    const boundary = "intello_electric_backup_boundary";

    const body =
      "--" + boundary + "\r\n" +
      "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
      JSON.stringify(metadata) + "\r\n" +

      "--" + boundary + "\r\n" +
      "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
      JSON.stringify(db) + "\r\n" +

      "--" + boundary + "--";

    const response = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "multipart/related; boundary=" + boundary
        },
        body
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error?.message || "Backup upload failed.");
    }

    setDriveStatus("Backup saved successfully");

    alert(
      "Backup Google Drive mein save ho gaya!\n\n" +
      "File: " + result.name
    );

  } catch (error) {
    setDriveStatus("Backup failed");
    alert("Backup Error: " + error.message);
  }
}

/* RESTORE FROM GOOGLE DRIVE */

async function restoreFromGoogleDrive() {
  if (!confirm(
    "Google Drive se backup restore karne par current browser data replace ho sakta hai. Continue?"
  )) {
    return;
  }

  try {
    setDriveStatus("Searching backups...");

    const token = await getGoogleDriveToken();

    const query =
      "name contains 'INTELLO_ELECTRIC_Backup_' and trashed=false";

    const listUrl =
      "https://www.googleapis.com/drive/v3/files" +
      "?pageSize=100" +
      "&orderBy=modifiedTime%20desc" +
      "&fields=files(id,name,modifiedTime)" +
      "&q=" + encodeURIComponent(query);

    const listResponse = await fetch(listUrl, {
      headers: {
        Authorization: "Bearer " + token
      }
    });

    const listData = await listResponse.json();

    if (!listResponse.ok) {
      throw new Error(
        listData.error?.message || "Backup list nahi mili."
      );
    }

    const files = listData.files || [];

    if (!files.length) {
      setDriveStatus("No backup found");
      alert("Google Drive mein INTELLO ELECTRIC backup nahi mila.");
      return;
    }

    const choices = files.map((file, index) =>
      `${index + 1}. ${file.name}`
    ).join("\n");

    const answer = prompt(
      "Restore ke liye backup number enter karein:\n\n" + choices
    );

    if (answer === null) return;

    const selectedNumber = Number(answer);

    if (
      !Number.isInteger(selectedNumber) ||
      selectedNumber < 1 ||
      selectedNumber > files.length
    ) {
      alert("Invalid backup number.");
      return;
    }

    const selectedFile = files[selectedNumber - 1];

    if (!confirm(
      "Kya aap is backup ko restore karna chahte hain?\n\n" +
      selectedFile.name +
      "\n\nCurrent data replace ho sakta hai."
    )) {
      return;
    }

    setDriveStatus("Downloading backup...");

    const fileResponse = await fetch(
      "https://www.googleapis.com/drive/v3/files/" +
      encodeURIComponent(selectedFile.id) +
      "?alt=media",
      {
        headers: {
          Authorization: "Bearer " + token
        }
      }
    );

    if (!fileResponse.ok) {
      throw new Error("Backup file download nahi hui.");
    }

    const backupData = await fileResponse.json();

    if (
      !backupData ||
      !Array.isArray(backupData.items) ||
      !Array.isArray(backupData.bills)
    ) {
      throw new Error("Backup file valid POS backup nahi hai.");
    }

    const restoredDB = normalizeDB(backupData);

    if (!restoredDB) {
      throw new Error("Backup data restore nahi ho saka.");
    }

    db = restoredDB;
    save();
    refresh();

    setDriveStatus("Restore successful");

    alert("Google Drive backup successfully restore ho gaya!");

  } catch (error) {
    setDriveStatus("Restore failed");
    alert("Restore Error: " + error.message);
  }
}
document.addEventListener("DOMContentLoaded", () => {
  checkGoogleDriveStatus();
});
