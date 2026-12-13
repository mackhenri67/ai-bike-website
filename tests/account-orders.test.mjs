import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const unit={exports:{}};
const source=ts.transpileModule(readFileSync(new URL('../lib/account-orders.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
vm.runInThisContext('(function(exports){'+source+'})')(unit.exports);
const {filterAccountOrders,getReturnableOrderItems,isOrderWithinReturnWindow,getOrderReturnDeadline,getGcashCancellationEligibility,isReturnRequestBlockingRating,canCancelCustomerReturnRequest}=unit.exports;
const orders=[
 {id:'a',order_number:'ORD-100',status:'pending',order_items:[{product_name:'Everyday Helmet'}]},
 {id:'b',order_number:'ORD-101',status:'shipping',order_items:[{product_name:'Wheelset'}]},
 {id:'c',order_number:'ORD-102',status:'completed',order_items:[{product_name:'Frameset'}]},
 {id:'d',order_number:'ORD-103',status:'completed',order_items:[{product_name:'Handlebar'}]},
 {id:'e',order_number:'ORD-104',status:'cancelled',order_items:[]},
 {id:'f',order_number:'ORD-105',status:'cancelled',gcash_refund_pending:true,order_items:[]},
 {id:'g',order_number:'ORD-106',status:'cancelled',payment_status:'refunded',gcash_refund_pending:false,order_items:[]},
];
test('The Returns / refunds filter combines return requests and pending GCash refunds without a duplicate tab',()=>{
 assert.deepEqual(filterAccountOrders(orders,'returns',['d','unknown']).map(o=>o.id),['d','f']);
 assert.deepEqual(filterAccountOrders(orders,'cancelled',[]).map(o=>o.id),['e','g']);
 assert.deepEqual(filterAccountOrders(orders,'all',[]).map(o=>o.id),['a','b','c','d','e','f','g']);
 assert.equal(filterAccountOrders(orders,'returns',[]).length,1);
});
test('A product rating closes returns only for the order that was rated; a build rating closes the whole build',()=>{
 const items=[
  {id:'rated-current',product_review:{order_id:'c'}},
  {id:'rated-older',product_review:{order_id:'older-order'}},
  {id:'unrated',product_review:null},
 ];
 assert.deepEqual(getReturnableOrderItems('c',false,false,items).map(item=>item.id),['rated-older','unrated']);
 assert.deepEqual(getReturnableOrderItems('c',true,true,items),[]);
 assert.deepEqual(getReturnableOrderItems('c',true,false,items).map(item=>item.id),items.map(item=>item.id));
});

test('Search works with category filters, case differences and missing order items',()=>{
 assert.deepEqual(filterAccountOrders(orders,'all',[],'  HELMET  ').map(o=>o.id),['a']);
 assert.deepEqual(filterAccountOrders(orders,'completed',[],'ord-103').map(o=>o.id),['d']);
 assert.equal(filterAccountOrders(orders,'shipping',[],'helmet').length,0);
 assert.equal(filterAccountOrders([{...orders[0],order_items:undefined}],'all',[],'nothing').length,0);
});

test('Event filters separate QR-completed tickets from unscanned paid tickets',()=>{
 const events=[{id:'pending',status:'registered',payment_status:'pending',attendance_status:'not_checked_in'},{id:'rejected',status:'registered',payment_status:'rejected',attendance_status:'not_checked_in'},{id:'paid',status:'registered',payment_status:'paid',attendance_status:'not_checked_in'},{id:'completed',status:'registered',payment_status:'paid',attendance_status:'completed'},{id:'cancelled-paid',status:'cancelled',payment_status:'paid',attendance_status:'not_checked_in'},{id:'cancelled-unpaid',status:'cancelled',payment_status:'pending',attendance_status:'not_checked_in'}];
 const filter=unit.exports.filterAccountEvents;
 assert.deepEqual(filter(events,'all').map(e=>e.id),events.map(e=>e.id));
 assert.deepEqual(filter(events,'pending').map(e=>e.id),['pending','rejected']);
 assert.deepEqual(filter(events,'paid').map(e=>e.id),['paid']);
 assert.deepEqual(filter(events,'completed').map(e=>e.id),['completed']);
 assert.deepEqual(filter(events,'cancelled').map(e=>e.id),['cancelled-paid','cancelled-unpaid']);
 const cancelled=events.map(e=>e.id==='paid'?{...e,status:'cancelled'}:e);
 assert.equal(filter(cancelled,'paid').length,0);assert.equal(filter(cancelled,'cancelled').length,3);
});


test('In-progress return/refund requests block ratings; rejected or customer-cancelled requests unlock them',()=>{
 for(const status of ["pending","approved","return_selected","received","refunded","awaiting_item_return","refund_processing"])assert.equal(isReturnRequestBlockingRating(status),true);
 for(const status of ["rejected","cancelled"])assert.equal(isReturnRequestBlockingRating(status),false);
 assert.equal(isReturnRequestBlockingRating(""),false);
});
test('Product reviews unlock for completed purchases or settled refunds, never pending refunds',()=>{
 const canReview=unit.exports.canReviewOrderProducts;
 assert.equal(canReview({status:'completed',payment_status:'paid',gcash_refund_pending:false}),true);
 assert.equal(canReview({status:'completed',payment_status:'paid',gcash_refund_pending:false,hasReturnRequest:true}),false);
 assert.equal(canReview({status:'cancelled',payment_status:'refunded',gcash_refund_pending:false}),true);
 assert.equal(canReview({status:'cancelled',payment_status:'refunded',gcash_refund_pending:false,hasReturnRequest:true}),false);
 assert.equal(canReview({status:'cancelled',payment_status:'paid',gcash_refund_pending:true}),false);
 assert.equal(canReview({status:'cancelled',payment_status:'paid',gcash_refund_pending:false}),false);
 assert.equal(canReview({status:'pending',payment_status:'refunded',gcash_refund_pending:false}),false);
});
test('Customer order cancellation is available only while the order is still placed',()=>{
 const canCancel=unit.exports.canCancelCustomerOrder;
 assert.equal(canCancel({status:'pending',fulfillment_stage:'order_placed'}),true);
 assert.equal(canCancel({status:'pending',fulfillment_stage:undefined}),true);
 assert.equal(canCancel({status:'pending',fulfillment_stage:'to_pack'}),false);
 assert.equal(canCancel({status:'pending',fulfillment_stage:'packing'}),false);
 assert.equal(canCancel({status:'shipping',fulfillment_stage:'order_placed'}),false);
 assert.equal(canCancel({status:'completed',fulfillment_stage:'delivered'}),false);
 assert.equal(canCancel({status:'cancelled',fulfillment_stage:'cancelled'}),false);
});

test('Paid and submitted-but-unverified GCash proofs always require refund details',()=>{
 for(const [orderPaymentStatus,gcashPaymentStatus] of [
  ["paid",null],["PAID",null],["pending","paid"],["pending","APPROVED"],
  ["pending","pending"],["pending","PENDING"],["pending",null],["pending_verification",null],
  ["successful",null],["pending","submitted"]
 ]){
  assert.equal(getGcashCancellationEligibility({paymentMethod:"GCash",orderPaymentStatus,gcashPaymentStatus,total:1200}),"refund_required");
 }
});
test('Only a GCash order with no submitted proof or an explicitly failed proof can use ordinary cancellation',()=>{
 assert.equal(getGcashCancellationEligibility({paymentMethod:"gcash",orderPaymentStatus:"pending",gcashPaymentStatus:null,total:1200}),"refund_required");
 assert.equal(getGcashCancellationEligibility({paymentMethod:"gcash",orderPaymentStatus:"pending",gcashPaymentStatus:"rejected",total:1200}),"unpaid");
 assert.equal(getGcashCancellationEligibility({paymentMethod:"gcash",orderPaymentStatus:"paid",gcashPaymentStatus:null,total:1200}),"refund_required");
 assert.equal(getGcashCancellationEligibility({paymentMethod:"gcash",orderPaymentStatus:"processing",gcashPaymentStatus:null,total:1200}),"unverified");
 assert.equal(getGcashCancellationEligibility({paymentMethod:"cod",orderPaymentStatus:"pending",gcashPaymentStatus:null,total:1200}),"not_gcash");
});
test('Return button eligibility is limited to the 72 hours after completion',()=>{
 const completedAt='2026-12-01T12:00:00.000Z';
 const order={status:'completed',completed_at:completedAt};
 const atCompletion=Date.parse(completedAt);
 assert.equal(isOrderWithinReturnWindow(order,atCompletion),true);
 assert.equal(isOrderWithinReturnWindow(order,atCompletion+71*60*60*1000),true);
 assert.equal(isOrderWithinReturnWindow(order,atCompletion+72*60*60*1000-1),true);
 assert.equal(isOrderWithinReturnWindow(order,atCompletion+72*60*60*1000),false);
 assert.equal(isOrderWithinReturnWindow(order,atCompletion+4*24*60*60*1000),false);
 assert.equal(isOrderWithinReturnWindow({...order,status:'shipping'},atCompletion),false);
 assert.equal(isOrderWithinReturnWindow({...order,completed_at:null},atCompletion),false);
 assert.equal(isOrderWithinReturnWindow({...order,completed_at:'not-a-date'},atCompletion),false);
 assert.equal(isOrderWithinReturnWindow(order,atCompletion-1),false);
});

test('Return deadline is exactly 72 hours after delivery or pickup completion',()=>{
 const completedAt='2026-12-01T12:00:00.000Z';
 const deadline=getOrderReturnDeadline(completedAt);
 assert.equal(deadline.toISOString(),'2026-12-04T12:00:00.000Z');
 assert.equal(getOrderReturnDeadline(null),null);
 assert.equal(getOrderReturnDeadline('not-a-date'),null);
});


test('Return request cancellation is restricted to Pending within the original 72-hour window',()=>{
 assert.equal(canCancelCustomerReturnRequest('pending',true),true);
 assert.equal(canCancelCustomerReturnRequest('pending',false),false);
 for(const status of ['approved','return_selected','received','refunded','rejected','cancelled']) {
  assert.equal(canCancelCustomerReturnRequest(status,true),false);
 }
});

test('A paid event ticket remains Paid only until check-in is recorded',()=>{
 const isAwaiting=unit.exports.isPaidEventTicketAwaitingCheckIn;
 assert.equal(isAwaiting({status:'registered',payment_status:'paid',attendance_status:'not_checked_in'}),true);
 assert.equal(isAwaiting({status:'registered',payment_status:'paid',attendance_status:null}),true);
 assert.equal(isAwaiting({status:'registered',payment_status:'paid',attendance_status:'completed'}),false);
 assert.equal(isAwaiting({status:'registered',payment_status:'pending',attendance_status:'not_checked_in'}),false);
 assert.equal(isAwaiting({status:'cancelled',payment_status:'paid',attendance_status:'not_checked_in'}),false);
});

test('Completed event registrations cannot be cancelled by customer or admin UI eligibility',()=>{
 const canCancel=unit.exports.canCancelEventRegistration;
 assert.equal(canCancel({status:'registered',attendance_status:'not_checked_in'}),true);
 assert.equal(canCancel({status:'registered',attendance_status:null}),true);
 assert.equal(canCancel({status:'registered',attendance_status:'completed'}),false);
 assert.equal(canCancel({status:'cancelled',attendance_status:'not_checked_in'}),false);
 assert.equal(canCancel({status:'cancelled',attendance_status:'completed'}),false);
});
