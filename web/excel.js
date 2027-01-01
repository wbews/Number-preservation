// 简单的无压缩 ZIP，用于无外部依赖的两张工作表。
function workbookZip(files) {
  const encoder = new TextEncoder(),
    parts = [],
    directory = [];
  let offset = 0,
    size = 0;
  const le = (n, count = 4) => Array.from({ length: count }, (_, i) => (n >>> (8 * i)) & 255);
  for (const [key, source] of Object.entries(files)) {
    const name = encoder.encode(key),
      data = encoder.encode(source);
    let crc = -1;
    for (const b of data) {
      crc ^= b;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    const fields = [
      20,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      33,
      0,
      ...le(~crc),
      ...le(data.length),
      ...le(data.length),
      ...le(name.length, 2),
      0,
      0,
    ];
    const local = Uint8Array.from([80, 75, 3, 4, ...fields, ...name]);
    const central = Uint8Array.from([
      80,
      75,
      1,
      2,
      20,
      0,
      ...fields,
      ...le(0),
      ...le(0),
      0,
      0,
      ...le(offset),
      ...name,
    ]);
    parts.push(local, data);
    directory.push(central);
    size += central.length;
    offset += local.length + data.length;
  }
  const n = le(directory.length, 2);
  return new Blob(
    [
      ...parts,
      ...directory,
      Uint8Array.from([80, 75, 5, 6, 0, 0, 0, 0, ...n, ...n, ...le(size), ...le(offset), 0, 0]),
    ],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
  );
}
function excelWorkbook(assets, names) {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const relationships = (items) =>
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    items
      .map(
        ([type, target], i) =>
          '<Relationship Id="rId' +
          (i + 1) +
          '" Type="' +
          rel +
          '/' +
          type +
          '" Target="' +
          target +
          '"/>'
      )
      .join('') +
    '</Relationships>';
  const text = (v) => esc(String(v ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ''));
  function sheet(rows) {
    const cols = rows[0]
      .map(
        (_, i) =>
          '<col min="' +
          (i + 1) +
          '" max="' +
          (i + 1) +
          '" width="' +
          (i === 0 ? 30 : 20) +
          '" customWidth="1"/>'
      )
      .join('');
    const lines = rows
      .map(
        (r, i) =>
          '<row r="' +
          (i + 1) +
          '">' +
          r
            .map((v, j) => {
              const ref = String.fromCharCode(65 + j) + (i + 1);
              return (
                '<c r="' +
                ref +
                '" ' +
                (typeof v === 'number'
                  ? 't="n"><v>' + v + '</v>'
                  : 't="inlineStr"><is><t xml:space="preserve">' + text(v) + '</t></is>') +
                '</c>'
              );
            })
            .join('') +
          '</row>'
      )
      .join('');
    return (
      '<worksheet xmlns="' +
      main +
      '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols>' +
      cols +
      '</cols><sheetData>' +
      lines +
      '</sheetData><autoFilter ref="A1:' +
      String.fromCharCode(64 + rows[0].length) +
      rows.length +
      '"/></worksheet>'
    );
  }
  const list = [
    [
      '资产名称',
      '分类',
      '到期日期',
      '续费金额',
      '币种',
      '续费周期',
      '服务商',
      '手机号码',
      '提醒状态',
      '备注',
    ],
  ];
  const paid = [
    ['资产名称', '分类', '续期日期', '原到期日期', '新到期日期', '实付金额', '币种', '备注'],
  ];
  for (const a of assets) {
    const cat = names.get(a.category) || '其他';
    list.push([
      a.name,
      cat,
      a.expireDate,
      a.amount,
      a.currency,
      periodText(a),
      a.provider,
      a.number,
      a.archived ? '已归档' : a.remindersEnabled === false ? '已暂停' : '已开启',
      a.remark,
    ]);
    for (const r of a.renewals || [])
      paid.push([a.name, cat, r.date, r.previous, r.until, r.amount, r.currency, r.note]);
  }
  return workbookZip({
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      ['workbook', 'worksheets/sheet1', 'worksheets/sheet2']
        .map(
          (path, i) =>
            '<Override PartName="/xl/' +
            path +
            '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' +
            (i ? 'worksheet' : 'sheet.main') +
            '+xml"/>'
        )
        .join('') +
      '</Types>',
    '_rels/.rels': relationships([['officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml':
      '<workbook xmlns="' +
      main +
      '" xmlns:r="' +
      rel +
      '"><sheets><sheet name="资产清单" sheetId="1" r:id="rId1"/><sheet name="续费历史" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': relationships([
      ['worksheet', 'worksheets/sheet1.xml'],
      ['worksheet', 'worksheets/sheet2.xml'],
    ]),
    'xl/worksheets/sheet1.xml': sheet(list),
    'xl/worksheets/sheet2.xml': sheet(paid),
  });
}
