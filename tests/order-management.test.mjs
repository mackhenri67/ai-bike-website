import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
const unit={exports:{}};vm.runInThisContext('(function(exports){'+ts.transpileModule(readFileSync(new URL('../lib/order-management.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText+'})')(unit.exports);
const {orderDay,orderDateLabel,orderMatchesKind,orderSaleLabel}=unit.exports;
test('Online and in-store sales share the correct parts/custom grouping',()=>{assert.equal(orderSaleLabel({sale_channel:'in_store'}),'In-store sale');assert.equal(orderSaleLabel({}),'Online sale');assert.equal(orderMatchesKind({custom_build_id:'build'},'custom'),true);assert.equal(orderMatchesKind({custom_build_id:null},'parts'),true);assert.equal(orderMatchesKind({custom_build_id:'build'},'parts'),false);});
test('Date groups follow Philippine midnight rather than server UTC date',()=>{assert.equal(orderDay('2026-11-14T16:00:00Z'),orderDay('2026-11-15T03:00:00Z'));assert.notEqual(orderDay('2026-11-14T15:59:59Z'),orderDay('2026-11-14T16:00:00Z'));assert.match(orderDateLabel('2026-11-14T16:00:00Z'),/15/);});

test('All includes both regular and custom bike orders',()=>{assert.equal(orderMatchesKind({custom_build_id:null},'all'),true);assert.equal(orderMatchesKind({custom_build_id:'build'},'all'),true);assert.equal(orderMatchesKind({custom_build_id:null},'custom'),false);});

test('Delivery confirmation accumulates one to five proof photos and submits every selected photo',()=>{
 const manager=readFileSync(new URL('../components/admin/orders/OrdersManager.tsx',import.meta.url),'utf8');
 const route=readFileSync(new URL('../app/api/admin/orders/[orderId]/delivery-proof/route.ts',import.meta.url),'utf8');
 assert.match(manager,/multiple/);
 assert.match(manager,/addDeliveryPhotos\(event\.currentTarget\.files\)/);
 assert.match(manager,/5 - deliveryPhotos\.length/);
 assert.match(manager,/setDeliveryPhotos\(\(current\) => \[\.\.\.current, \.\.\.accepted\]\)/);
 assert.match(manager,/form\.append\("photos", photo\)/);
 assert.match(route,/form\.getAll\("photos"\)/);
 assert.match(route,/const MAX_PHOTOS = 5/);
 assert.match(route,/photo_paths: paths/);
});

test('Customer proof of delivery opens a dark full-screen gallery with previous and next controls',()=>{
 const viewer=readFileSync(new URL('../components/customer/ProofOfDeliveryViewer.tsx',import.meta.url),'utf8');
 const css=readFileSync(new URL('../components/customer/ProofOfDeliveryViewer.module.css',import.meta.url),'utf8');
 assert.match(viewer,/role="dialog"/);
 assert.match(viewer,/aria-label="Close proof of delivery"/);
 assert.match(viewer,/aria-label="Previous photo"/);
 assert.match(viewer,/aria-label="Next photo"/);
 assert.match(viewer,/event\.key === "Escape"/);
 assert.match(viewer,/event\.key === "ArrowRight"/);
 assert.match(css,/position:fixed/);
 assert.match(css,/background:rgba\(8,12,9,.9\)/);
 assert.match(css,/\.previous\{left:22px\}/);
 assert.match(css,/\.next\{right:22px\}/);
});

test('Fulfillment printouts combine a compact 4x6 waybill with an itemized receipt',()=>{
 const manager=readFileSync(new URL('../components/admin/orders/OrdersManager.tsx',import.meta.url),'utf8');
 const css=readFileSync(new URL('../components/admin/orders/OrdersManager.module.css',import.meta.url),'utf8');
 assert.match(manager,/WAYBILL \+ RECEIPT/);
 assert.match(manager,/PICKUP SLIP \+ RECEIPT/);
 assert.match(manager,/item\.product_name/);
 assert.match(manager,/item\.quantity/);
 assert.match(manager,/item\.unit_price/);
 assert.match(manager,/item\.line_total/);
 assert.match(manager,/source\.subtotal/);
 assert.match(manager,/source\.shipping_fee/);
 assert.match(manager,/source\.discount/);
 assert.match(manager,/AMOUNT TO COLLECT/);
 assert.match(css,/@page\{size:100mm 150mm;margin:0\}/);
 assert.match(css,/\.shippingLabelPayment/);
});

test('Proof of delivery link does not display a misleading photo count',()=>{
 const viewer=readFileSync(new URL('../components/customer/ProofOfDeliveryViewer.tsx',import.meta.url),'utf8');
 assert.match(viewer,/View Proof of Delivery/);
 assert.doesNotMatch(viewer,/photos\.length\s*>\s*1\s*\?\s*`\s*\(/);
});
