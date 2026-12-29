import { createHash, randomUUID } from 'node:crypto';
import { db } from './firebase';
import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
const scope={businessId:'star',branchId:'main'} as const;
const currencies=new Set(['USD','ZWL','ZiG']), units=new Set(['each','kg','g','litre','ml','pack','case']);
type Obj=Record<string,unknown>;
function err(code:'permission-denied'|'invalid-argument'|'already-exists'|'failed-precondition',message:string):never{throw new HttpsError(code,message)}
function int(v:unknown,min=0):number{if(!Number.isSafeInteger(v)||Number(v)<min)err('invalid-argument','Invalid amount or quantity');return Number(v)}
function str(v:unknown,max=120):string{if(typeof v!=='string'||!v.trim()||v.length>max)err('invalid-argument','Invalid text');return v.trim()}
function hash(x:unknown){return createHash('sha256').update(JSON.stringify(x)).digest('hex')}
async function authorize(uid:string,tx?:Transaction,owner=false){const x=(await(tx?tx.get(db.doc(`users/${uid}`)):db.doc(`users/${uid}`).get())).data();if(!x||x.uid!==uid||x.businessId!=='star'||x.branchId!=='main'||x.active!==true||!['owner','worker'].includes(x.role)||owner&&x.role!=='owner')err('permission-denied','Active membership required');return x}
function validate(type:string,p:Obj):Obj{if(type==='NEW_PRODUCT'){if(!units.has(String(p.unit))||!currencies.has(String(p.currency)))err('invalid-argument','Unsupported unit or currency');return {name:str(p.name),category:str(p.category),unit:p.unit,currency:p.currency,sku:typeof p.sku==='string'?p.sku.trim():'',barcode:typeof p.barcode==='string'?p.barcode.trim():'',buyingMinor:int(p.buyingMinor),sellingMinor:int(p.sellingMinor),quantityMilli:int(p.quantityMilli),minimumStockMilli:int(p.minimumStockMilli??0)}}if(type==='ADD_STOCK'){if(!currencies.has(String(p.currency))||!['paid','unpaid'].includes(String(p.paymentStatus)))err('invalid-argument','Unsupported currency or payment status');return {productId:str(p.productId),currency:p.currency,quantityMilli:int(p.quantityMilli,1),buyingMinor:int(p.buyingMinor),paymentStatus:p.paymentStatus,purchaseDate:str(p.purchaseDate,10),notes:typeof p.notes==='string'?p.notes.slice(0,500):''}}err('invalid-argument','Unsupported product operation')}
function totalMinor(unitMinor:number,qtyMilli:number){const n=BigInt(unitMinor)*BigInt(qtyMilli);return int(Number((n+500n)/1000n))}
async function create(tx:Transaction,p:Obj,actor:string,kind:'OPENING'|'PURCHASE'='OPENING',reviewer?:string){const sku=String(p.sku||`SE-${randomUUID().slice(0,8).toUpperCase()}`),barcode=String(p.barcode||'');const key=(k:string,v:string)=>db.doc(`productKeys/${hash([k,v.toLocaleLowerCase('en')])}`),sr=key('sku',sku),br=barcode?key('barcode',barcode):null;const ss=await tx.get(sr),bs=br?await tx.get(br):null;if(ss.exists||bs?.exists)err('already-exists','SKU or barcode already exists');const id=db.collection('products').doc().id,at=FieldValue.serverTimestamp(),qty=int(p.quantityMilli),buy=int(p.buyingMinor),cur=String(p.currency),cost=BigInt(buy)*10000n;tx.create(sr,{...scope,productId:id});if(br)tx.create(br,{...scope,productId:id});tx.create(db.doc(`products/${id}`),{...scope,id,name:p.name,sku,barcode,category:p.category,unit:p.unit,sellingPrice:{currency:cur,minor:p.sellingMinor},quantityMilli:qty,minimumStockMilli:p.minimumStockMilli,active:true,createdAt:at,updatedAt:at});tx.create(db.doc(`productFinancials/${id}`),{...scope,productId:id,currency:cur,averageCostMicros:cost.toString(),quantityMilli:qty,valuationMinor:totalMinor(buy,qty),value:{currency:cur,minor:totalMinor(buy,qty)},updatedAt:at});if(qty){const po=db.collection('stockPurchases').doc(),mv=db.collection('stockMovements').doc();tx.create(po,{...scope,id:po.id,productId:id,quantityMilli:qty,buyingMinor:buy,currency:cur,totalMinor:totalMinor(buy,qty),paymentStatus:kind==='OPENING'?'opening':'unpaid',submittedByUid:actor,approvedByUid:reviewer||actor,createdAt:at});tx.create(mv,{...scope,id:mv.id,productId:id,type:kind,quantityBeforeMilli:0,quantityAddedMilli:qty,quantityAfterMilli:qty,referenceId:po.id,actorUid:reviewer||actor,createdAt:at})}return id}
function object(value: unknown): Obj {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    err('invalid-argument', 'Expected an object');
  }
  return value as Obj;
}

export const manageProduct = onCall(async (req: CallableRequest<Obj>) => {
  const uid = req.auth?.uid;
  if (!uid) err('permission-denied', 'Sign in required');
  await authorize(uid, undefined, true);
  const data = object(req.data);
  const action = data.action;
  const requestId = str(data.requestId);
  const audit = db.doc(`auditLogs/${hash([uid, requestId])}`);
  const fingerprint = hash(data);

  return db.runTransaction(async tx => {
    await authorize(uid, tx, true);
    const previous = (await tx.get(audit)).data();
    if (previous) {
      if (previous.fingerprint !== fingerprint) err('already-exists', 'Request ID reused');
      return previous.result;
    }
    const at = FieldValue.serverTimestamp();
    function record(result: Obj) {
      tx.create(audit, {
        ...scope, actorUid: uid, action: `product.${action}`, productId: result.productId,
        fingerprint, result, createdAt: at,
      });
      return result;
    }

    if (action === 'create') {
      const payload = object(data.payload);
      str(payload.unit);
      str(payload.currency);
      const productId = await create(tx, validate('NEW_PRODUCT', payload), uid);
      return record({ productId });
    }
    if (action !== 'edit' && action !== 'archive' && action !== 'stock') {
      err('invalid-argument', 'Unsupported action');
    }
    const productId = str(data.productId);
    if (productId.includes('/')) err('invalid-argument', 'Invalid product ID');
    const product = db.doc(`products/${productId}`);
    const p = (await tx.get(product)).data();
    if (!p?.active || p.businessId !== scope.businessId || p.branchId !== scope.branchId) {
      err('failed-precondition', 'Product unavailable');
    }
    if (action === 'archive') {
      tx.update(product, { active: false, updatedAt: at });
      return record({ productId });
    }
    if (action === 'edit') {
      const v = object(data.payload);
      const changes: Obj = {};
      if (v.name !== undefined) changes.name = str(v.name);
      if (v.category !== undefined) changes.category = str(v.category);
      if (v.sellingPrice !== undefined) {
        const price = object(v.sellingPrice);
        if (price.currency !== p.sellingPrice.currency) err('invalid-argument', 'Currency mismatch');
        changes.sellingPrice = { currency: price.currency, minor: int(price.minor) };
      }
      if (!Object.keys(changes).length) err('invalid-argument', 'No editable fields');
      tx.update(product, { ...changes, updatedAt: at });
      return record({ productId });
    }

    const quantity = int(data.quantityMilli, 1);
    const buyingMinor = int(data.buyingMinor);
    const currency = str(data.currency, 3);
    const paymentStatus = data.paymentStatus;
    const purchaseDate = str(data.purchaseDate, 10);
    if (!currencies.has(currency) || (paymentStatus !== 'paid' && paymentStatus !== 'unpaid')
        || !/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate) || !Number.isFinite(Date.parse(purchaseDate))
        || new Date(purchaseDate).toISOString().slice(0, 10) !== purchaseDate) {
      err('invalid-argument', 'Invalid stock purchase');
    }
    const financial = db.doc(`productFinancials/${productId}`);
    const f = (await tx.get(financial)).data();
    const before = int(p.quantityMilli);
    if (!f || f.businessId !== scope.businessId || f.branchId !== scope.branchId
        || f.currency !== currency || p.sellingPrice.currency !== currency || f.quantityMilli !== before) {
      err('failed-precondition', 'Product or currency unavailable');
    }
    const quantityMilli = int(before + quantity);
    const denominator = BigInt(quantityMilli);
    const weighted = BigInt(f.averageCostMicros) * BigInt(before)
      + BigInt(buyingMinor) * 10000n * BigInt(quantity);
    const average = (weighted + denominator / 2n) / denominator;
    const averageCostMicros = average.toString();
    // 10,000 micros per minor unit and 1,000 milli-units per unit. Round half up.
    const valuationMinor = int(Number((weighted + 5000000n) / 10000000n));
    const total = totalMinor(buyingMinor, quantity);
    const purchase = db.collection('stockPurchases').doc();
    const movement = db.collection('stockMovements').doc();
    tx.update(product, { quantityMilli, updatedAt: at });
    tx.update(financial, { quantityMilli, averageCostMicros, valuationMinor, value: { currency, minor: valuationMinor }, updatedAt: at });
    tx.create(purchase, {
      ...scope, id: purchase.id, productId, quantityMilli: quantity, buyingMinor, currency,
      totalMinor: total, paymentStatus, purchaseDate, submittedByUid: uid, approvedByUid: uid, createdAt: at,
    });
    tx.create(movement, {
      ...scope, id: movement.id, productId, type: 'PURCHASE', quantityBeforeMilli: before,
      quantityAddedMilli: quantity, quantityAfterMilli: quantityMilli, referenceId: purchase.id,
      actorUid: uid, createdAt: at,
    });
    const paid = paymentStatus === 'paid';
    tx.create(db.collection(paid ? 'financialTransactions' : 'creditors').doc(), {
      ...scope, type: paid ? 'INVENTORY_PURCHASE' : 'INVENTORY_PAYABLE',
      status: paid ? 'BLOCKED_UNCONFIGURED_ACCOUNT' : 'BLOCKED_UNIDENTIFIED_CREDITOR',
      purchaseId: purchase.id, amount: { currency, minor: total }, createdAt: at,
    });
    return record({ purchaseId: purchase.id, productId, quantityMilli, averageCostMicros });
  });
});
