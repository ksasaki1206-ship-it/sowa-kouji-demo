import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { can } from '../assets/js/auth.js';
import { matchingProperties, propertyNameKey } from '../assets/js/property-search.js';
import { schedulePeriod, moveSchedule } from '../assets/js/schedule-period.js';
import { getStaffEvents, selectableRooms } from '../assets/js/workflow.js';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [app, html, css] = await Promise.all([read('../assets/js/app.js'), read('../index.html'), read('../assets/css/styles.css')]);
const section = (start, end) => app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
const properties = [
  { id:'A', name:'青葉　ハイツＡ', active:true, address:'1丁目' },
  { id:'B', name:'青葉 ハイツB', active:true, address:'2丁目' },
  { id:'C', name:'青葉ハイツ旧館', active:false }
];

test('新規物件の登録はadmin・office、管理はadminのみ', () => {
  for (const role of ['admin','office','worker']) {
    assert.equal(can(role, 'createProperty'), role !== 'worker');
    assert.equal(can(role, 'manageProperties'), role === 'admin');
  }
  assert.match(app, /id \? 'manageProperties' : 'createProperty'/);
  assert.match(app, /active\.closest\('label'\)\.classList\.toggle\('hidden', !editable \|\| creatingPropertyForCase/);
  assert.match(app, /editable \? .*class="btn edit-property"/);
});

test('物件の有効設定は案件からの登録とofficeで隠し、管理者の物件管理に戻すと再表示する', () => {
  const labelClasses = new Set(['confirm-check']);
  const label = { classList:{ toggle(name, hide) {
    if (hide) labelClasses.add(name);
    else labelClasses.delete(name);
  } } };
  const stub = { classList:{ toggle() {} }, querySelector:() => ({}), querySelectorAll:() => [] };
  const form = { ...stub, elements:{ active:{ closest:selector => {
    assert.equal(selector, 'label');
    return label;
  } } } };
  const ctx = { can, propertyList:() => [], $:id => id === 'propertyForm' ? form : stub };
  runInNewContext(section('function renderPropertyAdmin()', 'async function saveProperty('), ctx);
  for (const [role, fromCase, hidden] of [
    ['admin', true, true], ['admin', false, false],
    ['office', false, true], ['office', true, true], ['admin', false, false]
  ]) {
    ctx.sessionRole = role;
    ctx.creatingPropertyForCase = fromCase;
    ctx.renderPropertyAdmin();
    assert.equal(labelClasses.has('hidden'), hidden);
  }
  assert.match(app, /<form id="propertyForm"[^>]*>[^]*?<label class="confirm-check"><input type="checkbox" name="active"/);
  // 共通の .confirm-check は display:flex!important のため、非表示指定の優先度を高くする。
  assert.ok(/#propertyForm\s+\.confirm-check\.hidden\s*\{\s*display:\s*none\s*!important\s*;?\s*\}/.test(css));
});

test('物件名の部分検索と表記ゆれ、無効物件の除外', () => {
  assert.equal(propertyNameKey('  青葉　 ハイツＡ '), '青葉 ハイツa');
  assert.deepEqual(matchingProperties(properties, 'ﾊｲﾂa').map(p => p.id), ['A']);
  assert.equal(matchingProperties(properties, '青葉').length, 2);
  assert.equal(matchingProperties(properties, '').length, 2);
  assert.equal(matchingProperties(properties, '旧館').length, 0);
  assert.equal(matchingProperties(properties, '未登録').length, 0);
});

test('物件名を検索し直すと旧物件と仮部屋を解除し、登録したIDを選び直せる', () => {
  const select = () => ({
    set innerHTML(html) {
      this.html = html;
      this.options = Array.from(html.matchAll(/<option value="([^"]*)"/g), m => ({ value:m[1] }));
      this.value = this.options[0].value;
    }
  });
  const elements = { propertyId:select(), roomId:select(), property:{}, room:{}, address:{}, owner:{}, note:{ value:'保持' } };
  const nodes = { caseForm:{ elements }, propertyMatchStatus:{}, propertyMatches:{}, casePropertyInfo:{}, propertyQuery:{ addEventListener(type, handler) { this[type] = handler; } } };
  const context = {
    $:id => nodes[id], matchingProperties, selectableRooms, esc:String, normalizePropertyName:v => v.trim(),
    propertyList:() => properties, propertyById:id => properties.find(p => p.id === id),
    roomById:() => null, roomList:() => [], pendingCaseRoomDraft:{ propertyId:'A', roomNumber:'101' },
    CASE_ROOM_DRAFT_VALUE:'draft'
  };
  runInNewContext(section('function propertyOwnerSummary', 'function selectDraftRoomForCase') +
    section("  $('propertyQuery').addEventListener('input'", "  $('propertyMatches').addEventListener('click'"), context);
  elements.propertyId.value = 'A';
  elements.roomId.value = 'draft';
  nodes.propertyQuery.input({ currentTarget:{ value:'ハイツB' } });
  assert.equal(context.pendingCaseRoomDraft, null);
  assert.equal(elements.propertyId.value, '');
  assert.equal(elements.roomId.value, '');
  assert.equal(elements.address.value, '');
  assert.match(elements.propertyId.html, /2丁目/);
  assert.match(nodes.propertyMatches.innerHTML, /button class="property-match" type="button" data-id="B"/);
  assert.doesNotMatch(nodes.propertyMatches.innerHTML, /1丁目/);
  assert.doesNotMatch(elements.propertyId.html, /1丁目/);
  context.populateCasePropertySelect({ propertyId:'B' }, true);
  assert.equal(elements.propertyId.value, 'B');
  assert.equal(elements.address.value, '2丁目');
  assert.equal(elements.note.value, '保持');
});

test('物件登録中のキャンセルは案件画面を保持し、物件の保存成功時だけ選択へ戻る', () => {
  assert.match(app, /newPropertyFromCase'\)\.addEventListener\('click', \(\) => openPropertyAdmin\(true\)\)/);
  const save = section('async function saveProperty', 'function openPropertyDetail');
  assert.match(save, /await dataAccess\.properties\.create\(property\)[\s\S]*if \(!await persist\([\s\S]*populateCasePropertySelect\(\{ propertyId:property\.id \}, true\);[\s\S]*closePropertyAdmin\(true\)/);
  assert.doesNotMatch(save, /closeCaseModal|openCaseModal|dataAccess\.rooms\.create|dataAccess\.cases\.create/);
  assert.match(save, /name\.value = normalizePropertyName\(\$\('propertyQuery'\)\.value\)/);
  assert.match(app, /案件をキャンセルしても保存した物件は残ります/);
});

test('14日間は基準日を含み、年をまたいでも前後の期間に欠落や重複がない', () => {
  const period = schedulePeriod('fortnight', '2026-12-25');
  assert.equal(period.days.length, 14);
  assert.equal(period.end, '2027-01-07');
  assert.equal(period.days[7].month, 1);
  assert.equal(period.days[7].weekday, '金');
  assert.equal(period.days[8].weekend, true);
  const next = moveSchedule('fortnight', period.start, 1);
  assert.equal(next, '2027-01-08');
  assert.equal(moveSchedule('fortnight', next, -1), period.start);
  assert.equal(moveSchedule('week', '2026-12-25', 1), '2027-01-01');
  assert.equal(schedulePeriod('date','2026-12-25').days.length, 1);
});

test('暦月は月初から末日まで。月末、うるう年、年越しを考慮する', () => {
  assert.equal(schedulePeriod('month','2027-02-05').days.length, 28);
  const feb = schedulePeriod('month', moveSchedule('month','2028-01-31',1));
  assert.equal(feb.start, '2028-02-01');
  assert.equal(feb.end, '2028-02-29');
  assert.equal(moveSchedule('month','2026-12-31',1), '2027-01-01');
  assert.equal(moveSchedule('month','2027-01-31',-1), '2026-12-01');
  assert.equal(schedulePeriod('month','2027-04-30').days.length, 30);
});

test('担当者別は期間内の両端を含み、期間外・完了・取消・アーカイブを除外する', () => {
  const base = { surveyStaff:'A', surveyStaffId:'s1', workStaff:'B', workStaffId:'s2',
    surveyAt:'2026-12-25T00:00', workAt:'2027-01-07T23:59', status:'施工予定' };
  const state = { cases:[base, { ...base, status:'完了' }, { ...base, lifecycleStatus:'cancelled' },
    { ...base, isArchived:true }, { ...base, surveyAt:'2026-12-24T23:59', workAt:'2027-01-08T00:00' }] };
  const range = schedulePeriod('fortnight','2026-12-25');
  assert.deepEqual(getStaffEvents(state, 'range', range.start, range.end).map(e => e.type), ['survey','work']);
  assert.equal(getStaffEvents(state, 'date', '2027-01-07').length, 1);
});

test('物件別・担当者別の期間と前後移動を共通化し、スマホは操作を折り返す', () => {
  for (const id of ['scheduleScope','scheduleDate','schedulePrev','scheduleNext','scheduleToday','scheduleRange']) {
    assert.equal(html.split('id="' + id + '"').length, 2);
    assert.ok(html.indexOf('id="' + id + '"') < html.indexOf('id="propertySchedulePanel"'));
  }
  assert.match(html, /value="fortnight">2週間/);
  assert.match(html, /value="month" selected>1か月/);
  assert.match(app, /const \{ days \} = currentSchedulePeriod\(\)/);
  assert.match(app, /getStaffEvents\(state, 'range', start, end\)/);
  assert.match(css, /@media\(max-width:700px\)\{\s*\.period-bar\{display:grid/);
  assert.match(css, /\.period-bar \.btn,.*min-height:44px/);
});

test('物件登録を閉じると部屋の仮入力を保持し、保存成功後だけ案件の物件を切り替える', async () => {
  const control = { disabled:false };
  const fields = ['id','name','address','managementCompany','ownerName','parkingInfo','accessInfo','commonNote','active'];
  const form = {
    elements:Object.fromEntries(fields.map(key => [key, { value:'', focus() {} }])),
    querySelector:() => control
  };
  const nodes = {
    modal:{ inert:false }, propertyQuery:{ value:'  新棟 ' }, propertyForm:form,
    newPropertyFromCase:{ focus() {} }, newRoomFromCase:{ focus() {} },
    propertyAdminModal:{ classList:{ add() {}, remove() {} }, querySelector:() => ({}) }
  };
  const saved = [];
  let selectedId = '', error = '', reject = true;
  const draft = { propertyId:'A', roomNumber:'222' };
  const context = {
    $:id => nodes[id], sessionRole:'office', can, editingCaseSnapshot:null, creatingPropertyForCase:false,
    resetPropertyForm() {}, renderPropertyAdmin() {}, normalizePropertyName:v => v.trim(),
    propertyNameKey, propertyList:() => properties, pendingCaseRoomDraft:draft,
    runUiAction:fn => fn(), runWithPending:(_,fn) => fn(), createProperty:() => ({ id:'new' }),
    setFormError:(_,message) => { error = message; }, state:{}, addAudit() {}, persist:async () => true,
    populateCasePropertySelect:({ propertyId }) => { selectedId = propertyId; }, populateCaseRoomSelect() {},
    dataAccess:{ properties:{ async create(item) { if (reject) throw { status:409 }; saved.push(item); return item; } } }
  };
  runInNewContext(section('const PROPERTY_FIELD_LABELS', 'function resetPropertyForm') +
    section('async function saveProperty(event)', 'function openPropertyDetail'), context);
  context.openPropertyAdmin(true);
  assert.equal(form.elements.name.value, '新棟');
  assert.equal(nodes.modal.inert, true);
  context.closePropertyAdmin();
  assert.equal(nodes.modal.inert, false);
  assert.equal(context.pendingCaseRoomDraft, draft);
  assert.equal(saved.length, 0);
  context.openPropertyAdmin(true);
  const submit = () => context.saveProperty({ preventDefault() {}, currentTarget:form });
  await submit();
  assert.match(error, /登録されている可能性/);
  assert.equal(context.pendingCaseRoomDraft, draft);
  assert.equal(selectedId, '');
  assert.equal(nodes.modal.inert, true);
  reject = false;
  await submit();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].active, true);
  assert.equal(selectedId, 'new');
  assert.equal(nodes.modal.inert, false);
  assert.equal(context.pendingCaseRoomDraft, null);
});

test('物件別と担当者別で表示期間を保ち、今日と前後の操作が連動する', () => {
  const nodes = { scheduleScope:{ value:'fortnight' }, scheduleDate:{
    value:'2026-12-25', validity:{ valid:true }, min:'1000-01-01', max:'9998-12-31'
  }, schedulePrev:{}, scheduleNext:{}, scheduleRange:{} };
  const context = { $:id => nodes[id], scheduleMode:'property', schedulePeriod, moveSchedule,
    todayKey:() => '2026-12-25', fmtDate:v => v, setScheduleMode:() => context.currentSchedulePeriod() };
  runInNewContext(section('function currentSchedulePeriod()', 'function scheduleTable('), context);
  context.stepSchedule(1);
  assert.equal(nodes.scheduleDate.value, '2027-01-08');
  context.scheduleMode = 'staff';
  assert.equal(context.currentSchedulePeriod().end, '2027-01-21');
  context.stepSchedule(-1);
  assert.equal(nodes.scheduleDate.value, '2026-12-25');
  nodes.scheduleScope.value = 'month';
  context.stepSchedule(1);
  assert.equal(nodes.scheduleRange.textContent, '2027年1月');
  context.stepSchedule(0);
  assert.equal(nodes.scheduleRange.textContent, '2026年12月');
});
