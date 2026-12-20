// Сборка Word-файла доверенности по образцу ООО «Софт Трейд».
// buildPoaDoc(docx, data, images) -> docx.Document
//   data: { doc_no, doc_date, valid_until, full_name, passport_no, vehicle_make,
//           vehicle_plate, trailer_plate, supplier_name, contract_no, contract_date,
//           goods, carrier }   (даты в формате YYYY-MM-DD)
//   images: { logo: ArrayBuffer|Uint8Array, stamp: ArrayBuffer|Uint8Array } (JPEG)

function poaFmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

function poaBodyText(d) {
  const vehicle = [
    `управляющим транспортным средством ${d.vehicle_make || ''}`.trimEnd(),
    d.vehicle_plate ? `, гос. номер ${d.vehicle_plate}` : '',
    d.trailer_plate ? ` прицеп гос. номер ${d.trailer_plate}` : '',
  ].join('');
  const contract = d.contract_no
    ? `, на основании контракта № - ${d.contract_no}${d.contract_date ? ` от ${poaFmtDate(d.contract_date)} г.` : ''}`
    : '';
  const goods = d.goods ? ` (${d.goods})` : '';
  return 'Настоящей доверенностью ООО “СОФТ ТРЕЙД”, являясь юридическим лицом, ' +
    'учреждённым и действующим по законам Республики Армения, в лице директора Саргсяна Артура ' +
    `Эмиковича, действующего на основании Устава, доверяет водителю – экспедитору ${d.full_name}, ` +
    `паспорт ${d.passport_no}, ${vehicle}, получить от ${d.supplier_name}${contract}, ` +
    `материальные ценности${goods}. Настоящая доверенность выдана сроком до ` +
    `${poaFmtDate(d.valid_until)} г. включительно, без права на передоверия.`;
}

function buildPoaDoc(docx, d, images) {
  const { Document, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType,
    AlignmentType, BorderStyle, VerticalAlign } = docx;
  const FONT = 'Times New Roman';
  const SZ = 24; // 12 pt
  const run = (text, extra = {}) => new TextRun({ text, font: FONT, size: SZ, ...extra });
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const noBorders = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };

  // ширина текста: A4 11906 − поля 1701 − 850 = 9355
  const header = new Table({
    width: { size: 9355, type: WidthType.DXA },
    columnWidths: [3400, 5955],
    borders: noBorders,
    rows: [new TableRow({ children: [
      new TableCell({
        width: { size: 3400, type: WidthType.DXA }, borders: noBorders, verticalAlign: VerticalAlign.CENTER,
        children: [new Paragraph({ children: [new ImageRun({
          type: 'jpg', data: images.logo, transformation: { width: 187, height: 79 },
        })] })],
      }),
      new TableCell({
        width: { size: 5955, type: WidthType.DXA }, borders: noBorders, verticalAlign: VerticalAlign.CENTER,
        children: [
          new Paragraph({ spacing: { after: 80 }, children: [run('ООО “СОФТ ТРЕЙД”')] }),
          new Paragraph({ children: [run('Республика Армения, г. Ереван, ул. Шерама 90/6')] }),
          new Paragraph({ children: [run('+37411 277070')] }),
        ],
      }),
    ] })],
  });

  const children = [
    header,
    new Paragraph({ spacing: { before: 240 }, indent: { left: 240 }, children: [run(d.doc_no || '')] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 240, after: 240 }, children: [run('ДОВЕРЕННОСТЬ')] }),
    new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 600 }, children: [run(poaFmtDate(d.doc_date))] }),
    new Paragraph({
      alignment: AlignmentType.JUSTIFIED, indent: { firstLine: 709 }, spacing: { line: 276, after: 240 },
      children: [run(poaBodyText(d))],
    }),
  ];
  if (d.carrier) {
    children.push(new Paragraph({
      alignment: AlignmentType.JUSTIFIED, spacing: { line: 276, after: 120 },
      children: [run(`Услуги по международной грузоперевозке оказывает ${d.carrier}`)],
    }));
  }
  if (images.stamp) {
    children.push(new Paragraph({
      alignment: AlignmentType.CENTER, spacing: { before: 120 },
      children: [new ImageRun({ type: 'jpg', data: images.stamp, transformation: { width: 566, height: 203 } })],
    }));
  } else {
    children.push(new Paragraph({
      spacing: { before: 1200 }, tabStops: [{ type: docx.TabStopType.RIGHT, position: 9355 }],
      children: [run('Директор\t_______________  Саргсян А.Э.')],
    }));
  }

  return new Document({
    creator: 'SoftStock',
    title: `Доверенность ${d.doc_no || ''} ${d.full_name || ''}`.trim(),
    styles: { default: { document: { run: { font: FONT, size: SZ } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1701, right: 850 } } },
      children,
    }],
  });
}

function poaFileName(d) {
  const sup = (d.supplier_name || '').replace(/ООО|ОАО|ЗАО|LLC|[“”"«»']/g, '').trim().split(/\s+/)[0] || 'поставщик';
  const drv = (d.full_name || 'водитель').split(/\s+/)[0];
  return `Доверенность ${d.doc_no || ''} ${drv} ${sup} ${poaFmtDate(d.doc_date)}.docx`
    .replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ');
}

if (typeof module !== 'undefined') module.exports = { buildPoaDoc, poaBodyText, poaFmtDate, poaFileName };
