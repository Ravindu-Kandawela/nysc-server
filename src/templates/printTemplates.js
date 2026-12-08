'use strict';
/**
 * Official NYSC print templates.
 *
 * These reproduce the paper forms supplied by the centre:
 *   - monthly_report_form.pdf  (උපදේශක සටහන් — page 1 landscape, page 2 portrait)
 *   - Check List A.pdf         (Continue Assessment Check List — landscape)
 *
 * Templates are pure functions (data in → HTML string out) so they can be
 * previewed in the browser and rendered to PDF by pdfService (cssPageSize mode).
 */

const SI_MONTHS = [
  'ජනවාරි', 'පෙබරවාරි', 'මාර්තු', 'අප්‍රේල්', 'මැයි', 'ජූනි',
  'ජූලි', 'අගෝස්තු', 'සැප්තැම්බර්', 'ඔක්තෝබර්', 'නොවැම්බර්', 'දෙසැම්බර්'
];

const DEFAULT_APPROVER = 'යූ.එම්.ආර්. නිරෝෂා';
const DEFAULT_APPROVER_TITLE = 'මධ්‍යස්ථාන භාර නිලධාරී';
const DOTS = '...................................';

function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Plain YYYY-MM-DD → parts (no Date objects, per design rule #1) */
function parts(ymd) {
  const [y, m, d] = String(ymd || '').slice(0, 10).split('-');
  return { y, m: Number(m), d: Number(d), mm: m, dd: d };
}

function fmtHours(h) {
  const n = Number(h) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function fillOrDots(v) {
  return v ? esc(v) : DOTS;
}

/** Split a name over two lines like the official sheet ("B.L.Pasindu" / "Madushanka") */
function splitName(full) {
  const words = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [words[0] || '', ''];
  return [words.slice(0, -1).join(' '), words[words.length - 1]];
}

const TOOLBAR_CSS = `
  .no-print-bar {
    background: #0f172a; color: #fff; padding: 10px 24px;
    display: flex; justify-content: space-between; align-items: center;
    position: sticky; top: 0; z-index: 1000;
    font-family: 'Segoe UI', Arial, sans-serif; font-size: 13px; font-weight: 400;
  }
  .no-print-bar .btn {
    background: #2563eb; color: #fff; border: none; padding: 7px 14px; border-radius: 6px;
    cursor: pointer; font-weight: 600; margin-left: 8px; text-decoration: none; font-size: 13px;
    font-family: inherit;
  }
  .no-print-bar .btn-secondary { background: #475569; }
  @media screen {
    html { background: #cbd5e1; }
    .sheet { background: #fff; margin: 18px auto; box-shadow: 0 4px 18px rgba(0,0,0,.25); box-sizing: border-box; }
  }
  @media print {
    .no-print { display: none !important; }
    .sheet { margin: 0; box-shadow: none; }
  }
`;

function toolbar(title, pdfHref) {
  return `
  <div class="no-print no-print-bar">
    <div><strong>${title}</strong></div>
    <div>
      <button class="btn btn-secondary" onclick="window.print()">🖨️ Print</button>
      <a href="${pdfHref}" class="btn">⬇️ Download PDF</a>
    </div>
  </div>`;
}

// =====================================================================
// MONTHLY REPORT (උපදේශක සටහන්) — 2 pages
// =====================================================================
function renderMonthlyReport({ batch, settings = {}, meta = {}, page1, page2, period, isEdited = false, pdfHref = '#', minDiaryRows = 14 }) {
  const f = parts(period.from);
  const t = parts(period.to);
  const reportMonth = meta.report_month || SI_MONTHS[t.m - 1] || '';
  const year = meta.report_year || t.y || f.y || '';

  const courseName = meta.course_name ?? settings.course_title ?? batch.name;
  const teacherName = meta.teacher_name ?? settings.teacher_name ?? '';
  const centreTitle = meta.centre_title ?? settings.form_centre_si ?? 'අකුරැස්ස පුහුණු මධ්‍යස්ථානය';
  const centreShort = meta.centre_short ?? settings.centre_short_si ?? 'අකුරැස්ස';
  const approverName = meta.approver_name ?? settings.center_in_charge_name ?? settings.approver_name ?? DEFAULT_APPROVER;
  const approverTitle = meta.approver_title ?? settings.center_in_charge_title ?? DEFAULT_APPROVER_TITLE;
  const teacherDesignation = meta.teacher_designation ?? settings.teacher_designation;
  const serviceNo = meta.service_no ?? settings.service_no;
  const teacherPhone = meta.teacher_phone ?? settings.teacher_phone;

  // Declaration line: "2026 සැප්තැම්බර් මස 27 සිට ඔක්තෝබර් 26 දින දක්වා ..."
  const fromMonth = SI_MONTHS[f.m - 1] || '';
  const toPart = f.m === t.m ? `${t.dd}` : `${reportMonth} ${t.dd}`;
  const defaultDeclaration = `${esc(f.y)} ${fromMonth} මස ${esc(f.dd)} සිට ${toPart} දින දක්වා පසුගිය මස ප්‍රගතිය මෙයින් ඉදිරිපත් කරමි.`;
  const declaration = meta.declaration ? esc(meta.declaration) : defaultDeclaration;

  // ---- Page 1 module/hour lists (one data row, like the paper form) ----
  const moduleList = (key, totalVal, onlyNonZero) => {
    const rows = page1.rows.filter(r => !onlyNonZero || Number(r[key]) > 0);
    const lines = rows.map(r =>
      `<div class="li"><span>${esc(r.code)}</span><span>${fmtHours(r[key])}</span></div>`
    ).join('');
    // long lists flow into two mini-columns so the page stays a single sheet
    const cls = rows.length > 8 ? 'lists two' : 'lists';
    return `<div class="${cls}">${lines || '<div class="li"><span>-</span><span></span></div>'}</div>
      <div class="li tot"><span>එකතුව</span><span>${fmtHours(totalVal)}</span></div>`;
  };
  const tt = page1.totals;

  // ---- Page 2 diary rows (padded to look like the blank form) ----
  const diaryRows = page2.rows.map(r => {
    const p = parts(r.date);
    return `
      <td class="c date">${esc(p.y)}<br>${esc(p.mm)}.${esc(p.dd)}</td>
      <td>${esc(r.summary)}</td>
      <td>${esc(r.activities)}</td>
      <td class="c tm">${esc(r.time_text)}</td>
      <td class="c">${fmtHours(r.hours)}</td>`;
  });
  while (diaryRows.length < minDiaryRows) {
    diaryRows.push('<td></td><td></td><td></td><td></td><td></td>');
  }
  const rowCount = diaryRows.length;
  const dense = rowCount > minDiaryRows;
  const tbody = diaryRows.map((cells, i) => {
    const course = i === 0
      ? `<td class="course" rowspan="${rowCount}"><div class="vtext">${esc(courseName)}</div></td>`
      : '';
    // inject the merged course column after the date cell
    const idx = cells.indexOf('</td>') + 5;
    return `<tr>${cells.slice(0, idx)}${course}${cells.slice(idx)}</tr>`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="si">
<head>
  <meta charset="UTF-8">
  <title>උපදේශක සටහන් - ${esc(year)} - ${reportMonth} - ${esc(batch.name)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm 14mm 10mm 14mm; }
    @page land { size: A4 landscape; margin: 16mm 18mm 10mm 18mm; }

    * { box-sizing: border-box; }
    body {
      margin: 0; color: #000;
      font-family: 'Iskoola Pota', 'Noto Sans Sinhala', 'Nirmala UI', serif;
      font-size: 11pt;
    }
    .num { font-family: 'Times New Roman', Times, serif; font-weight: bold; }
    .u { text-decoration: underline; text-underline-offset: 3px; }
    .c { text-align: center; }
    table { border-collapse: collapse; width: 100%; table-layout: fixed; }
    th, td { border: 0.75pt solid #555; vertical-align: top; }

    /* ---------- Page 1 (landscape) ---------- */
    .p1 { page: land; break-after: page; }
    @media screen { .p1 { width: 297mm; min-height: 210mm; padding: 16mm 18mm 10mm; } }
    .p1-title { text-align: center; font-weight: bold; font-size: 12.5pt; margin: 6mm 0 3.5mm; }
    .p1-sub { text-align: center; font-weight: bold; font-size: 12pt; margin: 0 0 3.5mm; }
    .t1 { margin-top: 8mm; }
    .t1 th { font-weight: bold; font-size: 11pt; text-align: center; padding: 1.5mm 2mm; line-height: 1.45; vertical-align: top; }
    .t1 td { padding: 1.5mm 1.8mm; height: 38mm; font-size: 10pt; line-height: 1.35; }
    .t1 td.mid { vertical-align: middle; text-align: center; font-weight: bold; }
    .lists.two { column-count: 2; column-gap: 2.5mm; column-rule: 0.5pt dotted #999; }
    .li { display: flex; justify-content: space-between; gap: 3px; font-family: 'Times New Roman', Times, serif; font-size: 9.5pt; line-height: 1.28; break-inside: avoid; }
    .li.tot { border-top: 0.75pt solid #555; margin-top: 1mm; padding-top: 0.8mm; font-weight: bold; font-family: inherit; font-size: 10pt; }
    .li.tot span:last-child { font-family: 'Times New Roman', Times, serif; }
    .p1-foot { margin-top: 22mm; font-weight: bold; font-size: 11.5pt; line-height: 1.5; break-inside: avoid; }

    /* ---------- Page 2 (portrait) ---------- */
    @media screen { .p2 { width: 210mm; min-height: 297mm; padding: 12mm 14mm 10mm; } }
    .p2-title { text-align: center; font-weight: bold; font-size: 12pt; line-height: 1.5; margin: 3mm 0 5mm; }
    .p2-meta { display: flex; justify-content: space-between; font-size: 11pt; padding: 0 9mm 0 9mm; margin-bottom: 0.5mm; }
    .t2 thead { display: table-header-group; }
    .t2 tr { break-inside: avoid; }
    .t2 th { font-weight: normal; text-align: left; padding: 1mm 1.5mm; font-size: 11pt; line-height: 1.4; height: ${dense ? '22mm' : '26mm'}; vertical-align: top; }
    .t2 th.vh { vertical-align: middle; padding: 0; }
    .t2 td { padding: ${dense ? '0.35mm 1.2mm' : '0.8mm 1.3mm'}; font-size: ${dense ? '8pt' : '9pt'}; line-height: ${dense ? '1.12' : '1.2'}; height: ${dense ? '7mm' : '11.5mm'}; }
    .t2 td.date { font-family: 'Times New Roman', Times, serif; font-size: ${dense ? '8pt' : '9pt'}; line-height: 1.1; vertical-align: middle; }
    .t2 td.tm { white-space: nowrap; font-size: ${dense ? '7.5pt' : '8.5pt'}; }
    .t2 td.course { vertical-align: middle; padding: 2mm 0; }
    .vtext { writing-mode: vertical-rl; transform: rotate(180deg); margin: 0 auto; text-align: center; font-size: 10.5pt; line-height: 1.3; max-height: 100%; }
    .t2 th .vtext { font-size: 11pt; }
    .p2-decl { margin: 3.5mm 0 0 9mm; font-size: 11pt; break-inside: avoid; }
    .p2-sign { display: grid; grid-template-columns: 1fr 1fr; gap: 0 10mm; margin: 5mm 0 0 9mm; font-size: 11pt; break-inside: avoid; }
    .p2-sign .row { display: grid; grid-template-columns: 30mm 1fr; line-height: 1.5; }
    .p2-sign .gap { height: 3.5mm; }
    .keep { break-inside: avoid; }

    ${TOOLBAR_CSS}
  </style>
</head>
<body>
  ${toolbar(`උපදේශක සටහන්${isEdited ? ' (Edited)' : ''} — ${esc(period.from)} to ${esc(period.to)}`, pdfHref)}

  <!-- ==================== PAGE 1 (Landscape) ==================== -->
  <section class="sheet p1">
    <div class="p1-title">උපදේශක සටහන් <span class="num">- ${esc(year)} -</span> ${reportMonth} මාසය</div>
    <div class="p1-sub">${esc(centreTitle)}</div>
    <div class="p1-sub u">විෂය නිර්දේශයට අදාළ පැය ගණන</div>

    <table class="t1">
      <colgroup>
        <col style="width:14.5%"><col style="width:14.5%"><col style="width:9.6%">
        <col style="width:12.2%"><col style="width:12.2%"><col style="width:12.2%">
        <col style="width:12.2%"><col style="width:12.6%">
      </colgroup>
      <thead>
        <tr>
          <th>පාඨමාලාවේ<br>නම</th>
          <th>උපදේශකගේ<br>නම</th>
          <th>අදාළ<br>මාසය</th>
          <th>සම්පූර්ණ කළ යුතු මොඩියුලර් හා පැය ගණන</th>
          <th>පෙර මස වන විට සම්පූර්ණ කර ඇති මොඩියුලර් හා පැය ගණන</th>
          <th>අදාළ මාසයට සම්පූර්ණ කළ මොඩියුලර් හා පැය ගණන</th>
          <th>මෙතෙක් සම්පූර්ණ කර ඇති මොඩියුලර් හා පැය ගණන් වල එකතුව</th>
          <th>නිවැරදි බවට උපදේශකගේ අත්සන</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="mid">${esc(courseName)}</td>
          <td class="mid">${esc(teacherName)}</td>
          <td class="mid">${esc(year)}<br>${reportMonth}</td>
          <td>${moduleList('total_hours', tt.totalCurriculumHours, false)}</td>
          <td>${moduleList('prev_hours', tt.totalPrevHours, true)}</td>
          <td>${moduleList('this_month_hours', tt.totalThisMonthHours, true)}</td>
          <td>${moduleList('to_date_hours', tt.totalToDateHours, true)}</td>
          <td></td>
        </tr>
      </tbody>
    </table>

    <div class="p1-foot">
      ${esc(approverTitle)} (${esc(centreShort)})<br>
      ජාතික තරුණ සේවා සභාව.
    </div>
  </section>

  <!-- ==================== PAGE 2 (Portrait) ==================== -->
  <section class="sheet p2">
    <div class="p2-title u">
      ජාතික තරුණ සේවා සභාවේ සියළුම පුහුණු මධ්‍යස්ථාන වල සේවය කරනු ලබන<br>
      උපදේශක මණ්ඩලය විසින් ඉදිරිපත් කරනු ලබන මාසික ප්‍රගතිය
    </div>

    <div class="p2-meta">
      <span>මාසය :- ${esc(year)} ${reportMonth}</span>
      <span>පුහුණු මධ්‍යස්ථානය :- ${esc(centreShort)}</span>
    </div>

    <table class="t2">
      <colgroup>
        <col style="width:7.2%"><col style="width:9.5%"><col style="width:30.3%">
        <col style="width:29.4%"><col style="width:12.2%"><col style="width:11.4%">
      </colgroup>
      <thead>
        <tr>
          <th class="vh"><div class="vtext">දිනය</div></th>
          <th class="vh"><div class="vtext">පාඨමාලාවේ නම</div></th>
          <th>මොඩියුල අංකය/ කෙටි විස්තරය/ ලිපි ගොනු විස්තරය</th>
          <th>න්‍යායාත්මක/ ප්‍රායෝගික ක්‍රියාකාරකම්/ <span class="num">OJT</span> ස්ථානය</th>
          <th>ගත කළ කාලය</th>
          <th>ගතවූ පැය ගණන</th>
        </tr>
      </thead>
      <tbody>${tbody}</tbody>
    </table>

    <div class="keep">
      <div class="p2-decl">${declaration}</div>
      <div class="p2-sign">
        <div>
          <div class="row"><span>ඉදිරිපත් කළේ :-</span><span></span></div>
          <div class="gap"></div>
          <div class="row"><span>නම</span><span>:- ${fillOrDots(teacherName)}</span></div>
          <div class="row"><span>තනතුර</span><span>:- ${fillOrDots(teacherDesignation)}</span></div>
          <div class="gap"></div>
          <div class="row"><span>සේවා අංකය</span><span>:- ${fillOrDots(serviceNo)}</span></div>
          <div class="row"><span>දු.ක.අංකය</span><span>:- ${fillOrDots(teacherPhone)}</span></div>
        </div>
        <div>
          <div class="row"><span>අනුමත කළේ :-</span><span></span></div>
          <div class="gap"></div>
          <div class="row"><span>අත්සන :-</span><span></span></div>
          <div class="row"><span>නම</span><span>:- ${esc(approverName)}</span></div>
          <div class="row"><span>තනතුර</span><span>:- ${esc(approverTitle)}</span></div>
          <div class="row"><span>මුද්‍රාව</span><span>:-</span></div>
        </div>
      </div>
    </div>
  </section>
</body>
</html>`;
}

// =====================================================================
// CONTINUE ASSESSMENT CHECK LIST — Legal (1-page all students) or A4 (max 13/page)
// =====================================================================
const CHECKLIST_MAX_PER_PAGE = 13;
const CHECKLIST_MIN_COLUMNS = 12; // blank columns keep the sheet looking like the paper form

/**
 * Split students evenly over pages: 26 → 13 + 13, 17 → 9 + 8, 12 → 12.
 */
function paginateStudents(students, maxPerPage = CHECKLIST_MAX_PER_PAGE) {
  const n = students.length;
  if (n === 0) return [[]];
  const pages = Math.ceil(n / maxPerPage);
  const per = Math.ceil(n / pages);
  const out = [];
  for (let i = 0; i < n; i += per) out.push(students.slice(i, i + per));
  return out;
}

function renderChecklist({
  task,
  steps,
  students,
  resultsMap = {},
  compMap = {},
  settings = {},
  paperSize = 'legal',
  legalHref = '#',
  a4Href = '#',
  pdfHref = '#'
}) {
  const isLegal = String(paperSize).toLowerCase() !== 'a4';
  const maxPerPage = isLegal ? Math.max(students.length, 25) : CHECKLIST_MAX_PER_PAGE;
  const groups = paginateStudents(students, maxPerPage);
  const columns = Math.max(CHECKLIST_MIN_COLUMNS, ...groups.map(g => g.length));
  const centre = settings.institute_name || 'Technical Training Centre – Akuressa';
  const courseEn = settings.course_title_en_short || 'Information & Communication Technology Technician';
  const manySteps = steps.length > 6;
  const denseCols = isLegal && columns > 15;

  const fmtDate = (d) => {
    if (!d) return '';
    const p = parts(d);
    return `${p.dd}/${p.mm}/${String(p.y).slice(2)}`;
  };

  const sheet = (group, pageIdx) => {
    const cols = group.slice();
    while (cols.length < columns) cols.push(null);

    const nameHeads = cols.map(s => {
      if (!s) return '<th colspan="2" class="name"></th>';
      const [a, b] = splitName(s.full_name);
      return `<th colspan="2" class="name"><div class="vname">${esc(a)}${b ? '<br>' + esc(b) : ''}</div></th>`;
    }).join('');
    const attemptHeads = cols.map(() => '<th class="att">1</th><th class="att">2</th>').join('');

    const stepRows = steps.map(step => {
      const label = /^[A-Z]\d+\./.test(step.code || '') ? step.code : `${task.code}.${step.code}`;
      const cells = cols.map(s => {
        if (!s) return '<td></td><td></td>';
        const r = (resultsMap[s.id] && resultsMap[s.id][step.id]) || {};
        return `<td class="mk">${r[1] ? 'C' : ''}</td><td class="mk">${r[2] ? 'C' : ''}</td>`;
      }).join('');
      return `<tr class="step"><td class="st">${esc(label)} ${esc(step.title)}</td>${cells}</tr>`;
    }).join('');

    const compCells = cols.map(s => {
      const c = s && compMap[s.id];
      if (c && c.competent && c.date) return `<td colspan="2" class="cd">${esc(fmtDate(c.date))}</td>`;
      if (c && c.competent) return `<td colspan="2" class="mk">C</td>`;
      return '<td></td><td></td>';
    }).join('');

    const pageNote = groups.length > 1
      ? `<div class="pg-note">Page ${pageIdx + 1} of ${groups.length}</div>` : '';

    return `
  <section class="sheet">
    <div class="fit">
      <h1>${esc(courseEn)}</h1>
      <div class="hrow">
        <span>${esc(centre)}</span>
        <span class="right-head">Continue Assessment Check List <span class="nvq">NVQ - 4</span></span>
      </div>
      <div class="hrow">
        <span>Module Name :- ${esc(task.module_title)}</span>
        <span class="taskno">Task No :- ${esc(task.code)}</span>
      </div>
      <div class="task-title">${esc(task.title)}</div>

      <table class="grid">
        <colgroup>
          <col style="width:${denseCols ? '14.5%' : '17.5%'}">
          ${cols.map(() => '<col><col>').join('')}
        </colgroup>
        <thead>
          <tr class="names">
            <th rowspan="2" class="diag"><span class="dn">Name</span><span class="ds">Step</span></th>
            ${nameHeads}
          </tr>
          <tr class="atts">${attemptHeads}</tr>
        </thead>
        <tbody>
          ${stepRows}
          <tr class="comp"><td class="cl">Competent Date</td>${compCells}</tr>
        </tbody>
      </table>

      <div class="sig">
        <div><div>………………………..</div><div>Prepared by</div></div>
        <div><div>………………………..</div><div>Approved&nbsp; by</div></div>
      </div>
      ${pageNote}
    </div>
  </section>`;
  };

  // 20mm left gutter for standard 2-hole / file-binder punching on both Legal and A4
  const pageSizeCss = isLegal
    ? '@page { size: 355.6mm 215.9mm; margin: 9mm 10mm 7mm 20mm; }'
    : '@page { size: A4 landscape; margin: 9mm 10mm 7mm 18mm; }';

  const screenSheetCss = isLegal
    ? '.sheet { width: 355.6mm; height: 215.9mm; padding: 9mm 10mm 7mm 20mm; overflow: hidden; }'
    : '.sheet { width: 297mm; height: 210mm; padding: 9mm 10mm 7mm 18mm; overflow: hidden; }';

  const fitWidthMm = isLegal ? 325.6 : 269;
  const availHeightMm = isLegal ? 199 : 194;

  const customToolbar = `
  <div class="no-print no-print-bar">
    <div>
      <strong>Continue Assessment Check List — ${esc(task.code)} ${esc(task.title)}</strong>
      <span style="opacity:0.8; margin-left:8px;">(${students.length} students · ${isLegal ? 'Legal 1-Page Format' : `A4 Format, ${groups.length} page${groups.length > 1 ? 's' : ''}`})</span>
    </div>
    <div style="display:flex; align-items:center;">
      <span style="font-size:12px; color:#cbd5e1; margin-right:6px;">Paper Size:</span>
      <a href="${legalHref}" class="btn" style="background:${isLegal ? '#059669' : '#334155'}; margin-left:4px;">📄 Legal (1 Page - All Names)</a>
      <a href="${a4Href}" class="btn" style="background:${!isLegal ? '#059669' : '#334155'}; margin-left:4px;">📄 A4 (2 Pages - Classic)</a>
      <button class="btn btn-secondary" onclick="window.print()">🖨️ Print</button>
      <a href="${pdfHref}" class="btn">⬇️ Download PDF</a>
    </div>
  </div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Continue Assessment Check List (${isLegal ? 'Legal' : 'A4'}) - ${esc(task.code)}</title>
  <style>
    ${pageSizeCss}
    * { box-sizing: border-box; }
    body { margin: 0; color: #000; font-family: 'Times New Roman', Times, serif; font-weight: bold; }
    .sheet { break-after: page; }
    .sheet:last-of-type { break-after: auto; }
    @media screen { ${screenSheetCss} }
    .fit { width: ${fitWidthMm}mm; transform-origin: top left; }

    h1 { text-align: center; font-size: ${denseCols ? '16.5pt' : '18pt'}; margin: 0 0 2.5mm; }
    .hrow { display: flex; justify-content: space-between; font-size: ${denseCols ? '12pt' : '13pt'}; margin-bottom: 2.5mm; }
    .right-head { padding-right: 15mm; }
    .nvq { margin-left: 9mm; }
    .taskno { padding-right: 31mm; }
    .task-title { text-align: right; font-size: 11pt; margin: -3mm 6mm 3.5mm 0; }

    table.grid { width: 100%; border-collapse: collapse; table-layout: fixed; margin-left: ${denseCols ? '0' : '2mm'}; width: ${denseCols ? '100%' : 'calc(100% - 2mm)'}; }
    .grid th, .grid td { border: 0.75pt solid #555; padding: 0; }
    .grid thead { display: table-header-group; }
    .grid tr { break-inside: avoid; }
    .names th { height: ${manySteps ? '27mm' : '31mm'}; vertical-align: bottom; }
    .diag {
      position: relative;
      background: linear-gradient(to bottom left, transparent calc(50% - 0.6pt), #333 50%, transparent calc(50% + 0.6pt));
    }
    .diag .dn { position: absolute; top: 7mm; right: 7mm; font-size: ${denseCols ? '13.5pt' : '15pt'}; }
    .diag .ds { position: absolute; bottom: 4mm; left: 8mm; font-size: ${denseCols ? '13.5pt' : '15pt'}; }
    .vname {
      writing-mode: vertical-rl; transform: rotate(180deg);
      margin: 0 auto; padding: 1.5mm 0; font-size: ${denseCols ? '8.5pt' : '10.5pt'}; line-height: ${denseCols ? '1.05' : '1.15'}; white-space: nowrap;
      text-align: left;
    }
    .att { font-size: ${denseCols ? '9pt' : '12pt'}; height: ${denseCols ? '6.5mm' : '9mm'}; vertical-align: middle; text-align: center; }
    .st { font-size: ${manySteps ? '8.8pt' : '9.8pt'}; line-height: 1.12; padding: 0.4mm 1.5mm 0.6mm 2mm !important; vertical-align: top; text-align: left; }
    .mk { text-align: center; vertical-align: middle; font-family: 'Segoe UI Symbol', 'DejaVu Sans', sans-serif; font-size: ${denseCols ? '9.5pt' : '11pt'}; }
    .comp td { height: ${manySteps ? '8.5mm' : '10.5mm'}; }
    .cl { text-align: center; font-size: ${denseCols ? '10pt' : '11pt'}; vertical-align: middle; }
    .cd { text-align: center; vertical-align: middle; font-size: ${denseCols ? '6.6pt' : '8pt'}; white-space: nowrap; letter-spacing: ${denseCols ? '-0.2px' : '0'}; }

    .sig { display: flex; justify-content: space-between; margin: ${denseCols ? '7mm' : '9mm'} 0 0; font-size: 11pt; text-align: center; padding: 0 12mm 0 14mm; }
    .sig > div > div:first-child { margin-bottom: 1.5mm; }
    .pg-note { text-align: right; font-size: 8pt; font-weight: normal; color: #444; margin-top: 1mm; }

    ${TOOLBAR_CSS}
  </style>
</head>
<body>
  ${customToolbar}
  ${groups.map(sheet).join('')}
  <script>
    // Auto-fit: shrink a sheet only if its content is taller than one landscape page
    (function () {
      var mm = 96 / 25.4, availH = ${availHeightMm} * mm, baseW = ${fitWidthMm} * mm;
      document.querySelectorAll('.fit').forEach(function (el) {
        for (var i = 0; i < 3; i++) {
          var z = parseFloat(el.style.zoom || 1);
          var h = el.getBoundingClientRect().height / z;
          if (h <= availH) break;
          var nz = Math.max(0.6, availH / h * z * 0.995);
          el.style.zoom = nz;
          el.style.width = (baseW / nz) + 'px';
        }
      });
    })();
  </script>
</body>
</html>`;
}

/**
 * Render multiple tasks' checklists into a single multi-page HTML/PDF document
 */
function renderBatchChecklists({
  tasksData = [],
  students = [],
  settings = {},
  paperSize = 'legal',
  legalHref = '#',
  a4Href = '#',
  pdfHref = '#',
  titleLabel = 'All Marked Checklists'
}) {
  const isLegal = String(paperSize).toLowerCase() !== 'a4';
  const maxPerPage = isLegal ? Math.max(students.length, 25) : CHECKLIST_MAX_PER_PAGE;
  const groups = paginateStudents(students, maxPerPage);
  const columns = Math.max(CHECKLIST_MIN_COLUMNS, ...groups.map(g => g.length));
  const centre = settings.institute_name || 'Technical Training Centre – Akuressa';
  const courseEn = settings.course_title_en_short || 'Information & Communication Technology Technician';
  const denseCols = isLegal && columns > 15;

  const fmtDate = (d) => {
    if (!d) return '';
    const p = parts(d);
    return `${p.dd}/${p.mm}/${String(p.y).slice(2)}`;
  };

  const renderTaskSheets = (tItem) => {
    const { task, steps = [], resultsMap = {}, compMap = {} } = tItem;
    const manySteps = steps.length > 6;

    return groups.map((group, pageIdx) => {
      const cols = group.slice();
      while (cols.length < columns) cols.push(null);

      const nameHeads = cols.map(s => {
        if (!s) return '<th colspan="2" class="name"></th>';
        const [a, b] = splitName(s.full_name);
        return `<th colspan="2" class="name"><div class="vname">${esc(a)}${b ? '<br>' + esc(b) : ''}</div></th>`;
      }).join('');
      const attemptHeads = cols.map(() => '<th class="att">1</th><th class="att">2</th>').join('');

      const stepRows = steps.map(step => {
        const label = /^[A-Z]\d+\./.test(step.code || '') ? step.code : `${task.code}.${step.code}`;
        const cells = cols.map(s => {
          if (!s) return '<td></td><td></td>';
          const r = (resultsMap[s.id] && resultsMap[s.id][step.id]) || {};
          return `<td class="mk">${r[1] ? 'C' : ''}</td><td class="mk">${r[2] ? 'C' : ''}</td>`;
        }).join('');
        return `<tr class="step"><td class="st ${manySteps ? 'st-dense' : ''}">${esc(label)} ${esc(step.title)}</td>${cells}</tr>`;
      }).join('');

      const compCells = cols.map(s => {
        const c = s && compMap[s.id];
        if (c && c.competent && c.date) return `<td colspan="2" class="cd">${esc(fmtDate(c.date))}</td>`;
        if (c && c.competent) return `<td colspan="2" class="mk">C</td>`;
        return '<td></td><td></td>';
      }).join('');

      const pageNote = groups.length > 1
        ? `<div class="pg-note">Page ${pageIdx + 1} of ${groups.length} (${esc(task.module_code)} · ${esc(task.code)})</div>` : '';

      return `
  <section class="sheet ${manySteps ? 'many-steps' : ''}">
    <div class="fit">
      <h1>${esc(courseEn)}</h1>
      <div class="hrow">
        <span>${esc(centre)}</span>
        <span class="right-head">Continue Assessment Check List <span class="nvq">NVQ - 4</span></span>
      </div>
      <div class="hrow">
        <span>Module Name :- ${esc(task.module_title)}</span>
        <span class="taskno">Task No :- ${esc(task.code)}</span>
      </div>
      <div class="task-title">${esc(task.title)}</div>

      <table class="grid">
        <colgroup>
          <col style="width:${denseCols ? '14.5%' : '17.5%'}">
          ${cols.map(() => '<col><col>').join('')}
        </colgroup>
        <thead>
          <tr class="names">
            <th rowspan="2" class="diag"><span class="dn">Name</span><span class="ds">Step</span></th>
            ${nameHeads}
          </tr>
          <tr class="atts">${attemptHeads}</tr>
        </thead>
        <tbody>
          ${stepRows}
          <tr class="comp"><td class="cl">Competent Date</td>${compCells}</tr>
        </tbody>
      </table>

      <div class="sig">
        <div><div>………………………..</div><div>Prepared by</div></div>
        <div><div>………………………..</div><div>Approved&nbsp; by</div></div>
      </div>
      ${pageNote}
    </div>
  </section>`;
    }).join('');
  };

  const pageSizeCss = isLegal
    ? '@page { size: 355.6mm 215.9mm; margin: 9mm 10mm 7mm 20mm; }'
    : '@page { size: A4 landscape; margin: 9mm 10mm 7mm 18mm; }';

  const screenSheetCss = isLegal
    ? '.sheet { width: 355.6mm; height: 215.9mm; padding: 9mm 10mm 7mm 20mm; overflow: hidden; margin: 0 auto 14px; background: #fff; box-shadow: 0 2px 10px rgba(0,0,0,0.12); }'
    : '.sheet { width: 297mm; height: 210mm; padding: 9mm 10mm 7mm 18mm; overflow: hidden; margin: 0 auto 14px; background: #fff; box-shadow: 0 2px 10px rgba(0,0,0,0.12); }';

  const fitWidthMm = isLegal ? 325.6 : 269;
  const availHeightMm = isLegal ? 199 : 194;

  const customToolbar = `
  <div class="no-print no-print-bar">
    <div>
      <strong>Batch Checklists — ${esc(titleLabel)}</strong>
      <span style="opacity:0.8; margin-left:8px;">(${tasksData.length} Tasks · ${students.length} Students · ${isLegal ? 'Legal 1-Page Format' : 'A4 Format'})</span>
    </div>
    <div style="display:flex; align-items:center;">
      <span style="font-size:12px; color:#cbd5e1; margin-right:6px;">Paper Size:</span>
      <a href="${legalHref}" class="btn" style="background:${isLegal ? '#2f6348' : '#334155'}; margin-left:4px;">Legal (1 Page/Task)</a>
      <a href="${a4Href}" class="btn" style="background:${!isLegal ? '#2f6348' : '#334155'}; margin-left:4px;">A4 (2 Pages/Task)</a>
      <button class="btn btn-secondary" onclick="window.print()">Print All (${tasksData.length})</button>
      <a href="${pdfHref}" class="btn">Download Combined PDF</a>
    </div>
  </div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${esc(titleLabel)} (${isLegal ? 'Legal' : 'A4'})</title>
  <style>
    ${pageSizeCss}
    * { box-sizing: border-box; }
    body { margin: 0; color: #000; font-family: 'Times New Roman', Times, serif; font-weight: bold; }
    @media screen { body { background: #e5e7eb; } ${screenSheetCss} }
    .sheet { break-after: page; page-break-after: always; }
    .sheet:last-of-type { break-after: auto; page-break-after: auto; }
    .fit { width: ${fitWidthMm}mm; transform-origin: top left; }

    h1 { text-align: center; font-size: ${denseCols ? '16.5pt' : '18pt'}; margin: 0 0 2.5mm; }
    .hrow { display: flex; justify-content: space-between; font-size: ${denseCols ? '12pt' : '13pt'}; margin-bottom: 2.5mm; }
    .right-head { padding-right: 15mm; }
    .nvq { margin-left: 9mm; }
    .taskno { padding-right: 31mm; }
    .task-title { text-align: right; font-size: 11pt; margin: -3mm 6mm 3.5mm 0; }

    table.grid { width: 100%; border-collapse: collapse; table-layout: fixed; margin-left: ${denseCols ? '0' : '2mm'}; width: ${denseCols ? '100%' : 'calc(100% - 2mm)'}; }
    .grid th, .grid td { border: 0.75pt solid #555; padding: 0; }
    .grid thead { display: table-header-group; }
    .grid tr { break-inside: avoid; }
    .names th { height: 31mm; vertical-align: bottom; }
    .many-steps .names th { height: 27mm; }
    .diag {
      position: relative;
      background: linear-gradient(to bottom left, transparent calc(50% - 0.6pt), #333 50%, transparent calc(50% + 0.6pt));
    }
    .diag .dn { position: absolute; top: 7mm; right: 7mm; font-size: ${denseCols ? '13.5pt' : '15pt'}; }
    .diag .ds { position: absolute; bottom: 4mm; left: 8mm; font-size: ${denseCols ? '13.5pt' : '15pt'}; }
    .vname {
      writing-mode: vertical-rl; transform: rotate(180deg);
      margin: 0 auto; padding: 1.5mm 0; font-size: ${denseCols ? '8.5pt' : '10.5pt'}; line-height: ${denseCols ? '1.05' : '1.15'}; white-space: nowrap;
      text-align: left;
    }
    .att { font-size: ${denseCols ? '9pt' : '12pt'}; height: ${denseCols ? '6.5mm' : '9mm'}; vertical-align: middle; text-align: center; }
    .st { font-size: 9.8pt; line-height: 1.12; padding: 0.4mm 1.5mm 0.6mm 2mm !important; vertical-align: top; text-align: left; }
    .st-dense { font-size: 8.8pt; }
    .mk { text-align: center; vertical-align: middle; font-family: 'Segoe UI Symbol', 'DejaVu Sans', sans-serif; font-size: ${denseCols ? '9.5pt' : '11pt'}; }
    .comp td { height: 10.5mm; }
    .many-steps .comp td { height: 8.5mm; }
    .cl { text-align: center; font-size: ${denseCols ? '10pt' : '11pt'}; vertical-align: middle; }
    .cd { text-align: center; vertical-align: middle; font-size: ${denseCols ? '6.6pt' : '8pt'}; white-space: nowrap; letter-spacing: ${denseCols ? '-0.2px' : '0'}; }

    .sig { display: flex; justify-content: space-between; margin: ${denseCols ? '7mm' : '9mm'} 0 0; font-size: 11pt; text-align: center; padding: 0 12mm 0 14mm; }
    .sig > div > div:first-child { margin-bottom: 1.5mm; }
    .pg-note { text-align: right; font-size: 8pt; font-weight: normal; color: #444; margin-top: 1mm; }

    ${TOOLBAR_CSS}
  </style>
</head>
<body>
  ${customToolbar}
  ${tasksData.map(renderTaskSheets).join('\n')}
  <script>
    (function () {
      var mm = 96 / 25.4, availH = ${availHeightMm} * mm, baseW = ${fitWidthMm} * mm;
      document.querySelectorAll('.fit').forEach(function (el) {
        for (var i = 0; i < 3; i++) {
          var z = parseFloat(el.style.zoom || 1);
          var h = el.getBoundingClientRect().height / z;
          if (h <= availH) break;
          var nz = Math.max(0.6, availH / h * z * 0.995);
          el.style.zoom = nz;
          el.style.width = (baseW / nz) + 'px';
        }
      });
    })();
  </script>
</body>
</html>`;
}

// =====================================================================
// 3. OFFICIAL NVQ-4 LESSON PLAN & TEACHING RECORD
//    Classic Institutional / Academic Typography (20mm Left Gutter)
// =====================================================================
function renderLessonPlan({ batch, settings = {}, version, weeklyHours = 0, modules = [], totals = {}, pdfHref = '#', moduleId = null }) {
  const teacherName = settings.teacher_name || 'R.Kandawela';
  const teacherDesig = settings.teacher_designation || 'ICT Instructor';
  const approverName = settings.center_in_charge_name || settings.approver_name || DEFAULT_APPROVER;
  const approverTitle = settings.center_in_charge_title || DEFAULT_APPROVER_TITLE;
  const centreName = settings.institute_name || 'Technical Training Centre – Akuressa';
  const centreSi = settings.centre_name_si || 'තාක්ෂණික පුහුණු මධ්‍යස්ථානය - අකුරැස්ස';
  const courseName = settings.course_title || 'Information & Communication Technology Technician (ICTT)';

  // Filter modules if a specific moduleId was chosen
  const displayModules = moduleId ? modules.filter(m => m.module_id === Number(moduleId)) : modules;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Lesson Plan NVQ-4 - ${esc(batch.name)} - ${esc(courseName)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm 12mm 12mm 20mm;
    }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      font-family: 'Book Antiqua', 'Georgia', 'Times New Roman', 'Iskoola Pota', 'Nirmala UI', serif;
      margin: 0; padding: 0; color: #111; font-size: 9.8pt; line-height: 1.38;
    }
    .page {
      max-width: 210mm; margin: 18px auto; background: #fff; padding: 12mm 12mm 12mm 20mm;
      box-shadow: 0 4px 18px rgba(0,0,0,0.22);
    }
    @media print {
      body { background: #fff; }
      .page {
        max-width: none; margin: 0; padding: 0; box-shadow: none;
      }
      .no-print { display: none !important; }
      .page-break { page-break-before: always; }
      thead { display: table-header-group; }
      tr { break-inside: avoid; }
    }

    /* Classic Double-Rule Institutional Header */
    .header-box {
      text-align: center;
      border-bottom: 2.2pt double #111;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .header-org {
      font-size: 12.5pt;
      font-weight: bold;
      letter-spacing: 0.4px;
      color: #000;
    }
    .header-sub {
      font-size: 10.5pt;
      font-weight: bold;
      color: #222;
      margin-top: 2px;
    }
    .header-title {
      font-size: 13.5pt;
      font-weight: bold;
      color: #000;
      margin-top: 5px;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .header-ncs {
      font-size: 9.2pt;
      font-style: italic;
      color: #333;
      margin-top: 3px;
    }

    /* Formal Specification Table instead of web cards */
    .spec-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 14px;
      font-size: 9pt;
    }
    .spec-table td {
      border: 0.75pt solid #333;
      padding: 4px 8px;
      vertical-align: middle;
    }
    .spec-table td.lbl {
      background: #f3f4f6;
      font-weight: bold;
      width: 18%;
      color: #111;
    }
    .spec-table td.val {
      width: 32%;
      color: #000;
    }

    .section-title {
      font-size: 10.5pt;
      font-weight: bold;
      color: #000;
      border-bottom: 1pt solid #222;
      padding-bottom: 2px;
      margin: 14px 0 8px 0;
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }

    /* Modules overview table */
    .table-overview {
      width: 100%;
      border-collapse: collapse;
      font-size: 8.8pt;
      margin-bottom: 18px;
    }
    .table-overview th, .table-overview td {
      border: 0.75pt solid #333;
      padding: 4.5px 6px;
      vertical-align: middle;
    }
    .table-overview th {
      background: #eaecef;
      font-weight: bold;
      text-align: center;
      color: #000;
    }
    .table-overview td.c { text-align: center; font-family: 'Times New Roman', Times, serif; }
    .table-overview td.r { text-align: right; }

    /* Module unit block — Classic Framed Sheet */
    .mod-card {
      border: 1pt solid #222;
      margin-bottom: 18px;
      break-inside: avoid;
      background: #fff;
    }
    .mod-hdr {
      background: #eaecef;
      color: #000;
      border-bottom: 1pt solid #222;
      padding: 6px 10px;
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }
    .mod-code {
      font-size: 11pt;
      font-weight: bold;
      margin-right: 6px;
      font-family: 'Times New Roman', Times, serif;
    }
    .mod-name {
      font-size: 10.5pt;
      font-weight: bold;
    }
    .mod-hours {
      font-size: 8.8pt;
      font-weight: bold;
      font-family: 'Times New Roman', Times, serif;
    }
    .mod-body { padding: 8px 10px; }
    .mod-goal {
      border-left: 2pt solid #333;
      padding: 3px 8px;
      font-size: 8.8pt;
      line-height: 1.38;
      color: #111;
      margin-bottom: 8px;
      background: #fafafa;
    }

    /* Sessions table */
    .session-tbl {
      width: 100%;
      border-collapse: collapse;
      font-size: 8.5pt;
      margin-top: 6px;
    }
    .session-tbl th, .session-tbl td {
      border: 0.75pt solid #444;
      padding: 4.5px 6px;
      vertical-align: top;
    }
    .session-tbl th {
      background: #f3f4f6;
      font-weight: bold;
      color: #000;
      text-align: left;
    }
    .session-tbl td.c {
      text-align: center;
      font-family: 'Times New Roman', Times, serif;
    }
    .session-no {
      font-weight: bold;
      color: #000;
    }
    .session-topics {
      list-style: circle;
      margin: 2px 0 0 15px;
      padding: 0;
      font-size: 8.2pt;
      color: #111;
    }
    .session-topics li { margin-bottom: 1.5px; }
    .session-act {
      border-top: 0.5pt dotted #777;
      padding-top: 3px;
      font-size: 8pt;
      font-style: italic;
      color: #111;
      margin-top: 4px;
    }

    .mod-extras {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-top: 8px;
      font-size: 8pt;
    }
    .extra-box {
      border: 0.75pt solid #555;
      padding: 5px 8px;
      background: #fcfcfc;
    }
    .extra-box strong {
      color: #000;
      display: block;
      margin-bottom: 2px;
      font-size: 8pt;
      text-decoration: underline;
    }
    .extra-box ul { margin: 0 0 0 14px; padding: 0; color: #222; }

    /* Sign-off */
    .sig-block {
      display: flex;
      justify-content: space-between;
      margin-top: 26px;
      padding-top: 10px;
      border-top: 1pt solid #222;
      break-inside: avoid;
      font-size: 9.2pt;
    }
    .sig-box { width: 44%; }
    .sig-box p { margin: 2.5px 0; }
    .sig-line { border-bottom: 0.75pt dotted #222; height: 26px; margin-bottom: 6px; }

    ${TOOLBAR_CSS}
  </style>
</head>
<body>
  ${toolbar(`Lesson Plan NVQ-4 — ${esc(batch.name)} (${displayModules.length} Modules)`, pdfHref)}

  <div class="page">
    <div class="header-box">
      <div class="header-org">ජාතික තරුණ සේවා සභාව — NATIONAL YOUTH SERVICES COUNCIL</div>
      <div class="header-sub">${esc(centreSi)} / ${esc(centreName)}</div>
      <div class="header-title">MASTER LESSON PLAN &amp; TEACHING HOURS RECORD</div>
      <div class="header-ncs">${esc(courseName)} · NVQ Level 4 · National Competency Standard (NCS: ${esc(batch.ncs_code || 'K72S004')})</div>
    </div>

    <table class="spec-table">
      <tr>
        <td class="lbl">Batch / Intake :-</td>
        <td class="val"><strong>${esc(batch.name)}</strong></td>
        <td class="lbl">Curriculum Hours :-</td>
        <td class="val"><strong>${totals.curriculumHours || 720} Hours</strong> (16 Competency Units)</td>
      </tr>
      <tr>
        <td class="lbl">Instructor :-</td>
        <td class="val">${esc(teacherName)} (${esc(teacherDesig)})</td>
        <td class="lbl">Progress to Date :-</td>
        <td class="val"><strong>${totals.delivered || 0} / ${totals.planned || 720} Hours Taught</strong> (${totals.planned > 0 ? Math.round(((totals.delivered || 0) / totals.planned) * 100) : 0}%)</td>
      </tr>
    </table>

    ${!moduleId ? `
    <div class="section-title">Part I — Curriculum Modules &amp; Hour Allocation Summary</div>
    <table class="table-overview">
      <thead>
        <tr>
          <th style="width: 7%;">Code</th>
          <th style="width: 39%;">Module / Competency Unit Title</th>
          <th style="width: 9%;">Theory</th>
          <th style="width: 9%;">Practical</th>
          <th style="width: 9%;">Total</th>
          <th style="width: 9%;">Planned</th>
          <th style="width: 9%;">Taught</th>
          <th style="width: 9%;">Remarks</th>
        </tr>
      </thead>
      <tbody>
        ${modules.map(m => {
          const pct = m.plannedHours > 0 ? Math.round((m.deliveredHours / m.plannedHours) * 100) : 0;
          const statusTxt = pct >= 100 ? 'Completed' : pct > 0 ? `${pct}% Done` : 'Scheduled';
          return `
          <tr>
            <td class="c"><strong>${esc(m.code)}</strong></td>
            <td>${esc(m.title)}</td>
            <td class="c">${m.theory_hours}</td>
            <td class="c">${m.practical_hours}</td>
            <td class="c"><strong>${m.total_hours}</strong></td>
            <td class="c">${m.plannedHours}</td>
            <td class="c"><strong>${m.deliveredHours}</strong></td>
            <td class="c" style="font-size:8pt;font-style:${pct === 0 ? 'italic' : 'normal'};">${statusTxt}</td>
          </tr>`;
        }).join('')}
        <tr style="font-weight: bold; background: #eaecef;">
          <td colspan="2" style="text-align: right; padding-right: 10px;">Total Curriculum Hours :-</td>
          <td class="c">${modules.reduce((a,m)=>a+m.theory_hours,0)}</td>
          <td class="c">${modules.reduce((a,m)=>a+m.practical_hours,0)}</td>
          <td class="c">${totals.curriculumHours || 720}</td>
          <td class="c">${totals.planned || 720}</td>
          <td class="c">${totals.delivered || 0}</td>
          <td class="c">${totals.planned > 0 ? Math.round(((totals.delivered || 0) / totals.planned) * 100) : 0}%</td>
        </tr>
      </tbody>
    </table>
    ` : ''}

    <div class="section-title">Part II — Detailed Module Lesson Plans &amp; Practical Schemes</div>

    ${displayModules.map((m, idx) => `
      <div class="mod-card ${idx > 0 && !moduleId ? 'page-break' : ''}">
        <div class="mod-hdr">
          <div>
            <span class="mod-code">${esc(m.code)} :</span>
            <span class="mod-name">${esc(m.unit_title || m.title)}</span>
          </div>
          <div class="mod-hours">
            [ Theory: ${m.theory_hours}h | Practical: ${m.practical_hours}h | Total: ${m.total_hours}h | Taught: ${m.deliveredHours || 0}h ]
          </div>
        </div>

        <div class="mod-body">
          <div class="mod-goal">
            <strong>Learning Outcome / Competency Goal :-</strong> ${esc(m.goal || 'To equip trainees with standard competencies and practical workplace skills required under NVQ Level 4.')}
          </div>

          <table class="session-tbl">
            <thead>
              <tr>
                <th style="width: 24%;">Session No. &amp; Focus Area</th>
                <th style="width: 52%;">Topics Covered &amp; Practical Laboratory Assignment</th>
                <th style="width: 12%; text-align: center;">Allocated (Hrs)</th>
                <th style="width: 12%; text-align: center;">Completed (Hrs)</th>
              </tr>
            </thead>
            <tbody>
              ${m.sessions.length === 0 ? `
                <tr><td colspan="4" class="c" style="color: #444; padding: 10px;">Standard curriculum topics scheduled for this module.</td></tr>
              ` : m.sessions.map(s => `
                <tr>
                  <td>
                    <div class="session-no">Session ${s.session_no}: ${esc(s.title)}</div>
                    ${s.focus ? `<div style="font-size: 7.8pt; color: #333; margin-top: 2px;"><em>Focus: ${esc(s.focus)}</em></div>` : ''}
                    ${s.firstDate ? `<div style="font-size: 7.5pt; color: #444; margin-top: 2px; font-family: 'Times New Roman', serif;">Date: ${esc(s.firstDate)}${s.lastDate && s.lastDate !== s.firstDate ? ' – ' + esc(s.lastDate) : ''}</div>` : ''}
                  </td>
                  <td>
                    ${s.topics && s.topics.length ? `
                      <ul class="session-topics">
                        ${s.topics.map(t => `<li>${esc(t)}</li>`).join('')}
                      </ul>
                    ` : ''}
                    ${s.activity ? `
                      <div class="session-act">
                        <strong>Practical Exercise :-</strong> ${esc(s.activity)}
                      </div>
                    ` : ''}
                  </td>
                  <td class="c"><strong>${fmtHours(s.hours)}</strong></td>
                  <td class="c"><strong>${fmtHours(s.deliveredHours || 0)}</strong></td>
                </tr>
              `).join('')}
            </tbody>
          </table>

          <div class="mod-extras">
            <div class="extra-box">
              <strong>Instructional Resources &amp; Equipment :-</strong>
              ${m.resources && m.resources.length ? `
                <ul>${m.resources.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
              ` : '<span>Standard computer laboratory facilities and tools</span>'}
            </div>
            <div class="extra-box">
              <strong>Competency Assessment Criteria :-</strong>
              ${m.assessment && m.assessment.length ? `
                <ul>${m.assessment.map(a => `<li>${esc(a)}</li>`).join('')}</ul>
              ` : '<span>Practical demonstration, continuous assessment &amp; checklist evaluation</span>'}
            </div>
          </div>
        </div>
      </div>
    `).join('')}

    <div class="sig-block">
      <div class="sig-box">
        <strong>Prepared by (Course Instructor) :-</strong>
        <div class="sig-line"></div>
        <p>Name :- ${esc(teacherName)}</p>
        <p>Designation :- ${esc(teacherDesig)}</p>
        <p>Date :- ....................................................</p>
      </div>
      <div class="sig-box">
        <strong>Checked &amp; Approved by (Centre In-Charge) :-</strong>
        <div class="sig-line"></div>
        <p>Name :- ${esc(approverName)}</p>
        <p>Designation :- ${esc(approverTitle)}</p>
        <p>Date &amp; Official Seal :- ....................................</p>
      </div>
    </div>
  </div>
</body>
</html>`;
}

// =====================================================================
// MONTHLY PLAN CALENDAR (5-Column Mon-Fri Grid)
// Classic Editorial / Institutional Typography (20mm Left Gutter)
// =====================================================================
function renderMonthlyCalendarPlan({
  batch,
  settings = {},
  year,
  month,
  weeks = [],
  totals = {},
  pdfHref = '#'
}) {
  const MONTH_NAMES_EN = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const MONTH_NAMES_SI = [
    'ජනවාරි', 'පෙබරවාරි', 'මාර්තු', 'අප්‍රේල්', 'මැයි', 'ජූනි',
    'ජූලි', 'අගෝස්තු', 'සැප්තැම්බර්', 'ඔක්තෝබර්', 'නොවැම්බර්', 'දෙසැම්බර්'
  ];

  const mIdx = Math.max(0, Math.min(11, Number(month) - 1));
  const monthNameEn = MONTH_NAMES_EN[mIdx];
  const monthNameSi = MONTH_NAMES_SI[mIdx];

  const teacherName = settings.teacher_name || 'R.Kandawela';
  const teacherDesig = settings.teacher_designation || 'Computer Instructor';
  const approverName = settings.center_in_charge_name || settings.approver_name || DEFAULT_APPROVER;
  const approverTitle = settings.approver_title || DEFAULT_APPROVER_TITLE;
  const centreName = settings.centre_name_si || settings.form_centre_si || 'තාක්ෂණික පුහුණු මධ්‍යස්ථානය - අකුරැස්ස';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Monthly Plan - ${monthNameEn} ${year} - ${esc(batch.name)}</title>
  <style>
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    @page {
      size: A4 landscape;
      margin: 8mm 10mm 8mm 20mm;
    }
    body {
      font-family: 'Book Antiqua', 'Georgia', 'Times New Roman', 'Iskoola Pota', serif;
      margin: 0;
      padding: 0;
      color: #000;
      font-size: 8.5pt;
    }
    .page {
      width: 297mm;
      min-height: 210mm;
      margin: 14px auto;
      background: #fff;
      padding: 8mm 10mm 8mm 20mm;
      box-shadow: 0 4px 18px rgba(0,0,0,0.22);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    @media print {
      body { background: #fff; }
      .page {
        width: 100%;
        min-height: auto;
        margin: 0;
        padding: 0;
        box-shadow: none;
      }
      .no-print { display: none !important; }
      thead { display: table-header-group; }
      tr { break-inside: avoid; }
    }
    ${TOOLBAR_CSS}

    /* Classic Institutional Header */
    .plan-header {
      margin-bottom: 5px;
      text-align: center;
    }
    .plan-header .org-line {
      font-size: 10.5pt;
      font-weight: bold;
      color: #111;
      letter-spacing: 0.3px;
    }
    .plan-header .title-main {
      font-size: 15.5pt;
      font-weight: bold;
      letter-spacing: 1px;
      text-transform: uppercase;
      color: #000;
      margin: 2px 0 4px 0;
      text-decoration: underline;
      text-underline-offset: 3px;
    }
    .meta-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 3.5px 10px;
      border-top: 1.5pt solid #000;
      border-bottom: 1pt solid #000;
      font-size: 9.8pt;
      font-weight: bold;
      color: #000;
      background: #f5f5f5;
    }

    /* 5-Column Grid */
    .cal-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      margin-top: 4px;
      margin-bottom: 5px;
    }
    .cal-table th {
      background: #eaecef;
      color: #000;
      border: 1pt solid #000;
      padding: 5px 4px;
      font-size: 10pt;
      font-weight: bold;
      text-align: center;
      width: 20%;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .cal-table td {
      border: 1pt solid #111;
      vertical-align: top;
      padding: 4px 5px;
      height: 24.5mm;
      overflow: hidden;
      background: #ffffff;
    }

    /* Cell Variants */
    .cell-empty {
      background: #f9fafb !important;
      border: 1pt solid #888 !important;
    }
    .cell-before {
      background: #fafafa;
      color: #555;
    }
    .cell-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 3px;
      border-bottom: 0.6pt dotted #666;
      padding-bottom: 1.5px;
    }
    .day-num {
      font-family: 'Times New Roman', Times, serif;
      font-size: 10.5pt;
      font-weight: bold;
      color: #000;
      line-height: 1;
    }
    .day-hrs {
      font-family: 'Times New Roman', Times, serif;
      font-size: 7.8pt;
      font-weight: bold;
      color: #111;
      border: 0.5pt solid #444;
      padding: 0.5px 4px;
      background: #f3f4f6;
      line-height: 1.1;
    }

    /* Cell Content */
    .cell-body {
      font-size: 7.8pt;
      line-height: 1.24;
      color: #000;
      font-family: 'Calibri', 'Segoe UI', 'Iskoola Pota', sans-serif;
    }
    .topic-line {
      margin-bottom: 2.5px;
      font-weight: 500;
    }
    .topic-line strong {
      color: #000;
    }
    .tag-act, .tag-assign, .tag-software {
      font-style: italic;
      font-weight: bold;
      font-size: 7pt;
      color: #222;
    }

    /* Holidays — Classic Shaded Paper Cell (no emojis) */
    .cell-holiday {
      background: #f3f4f6 !important;
    }
    .holiday-box {
      color: #000;
      font-family: 'Book Antiqua', 'Times New Roman', serif;
      font-weight: bold;
      font-style: italic;
      font-size: 8.5pt;
      line-height: 1.3;
      margin-top: 6px;
      text-align: center;
      padding: 4px 3px;
      border: 0.5pt dashed #555;
      background: #fff;
    }

    /* Footer styling */
    .plan-footer {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      padding-top: 5px;
      border-top: 1.5pt double #000;
      margin-top: 3px;
      font-size: 8.8pt;
    }
    .ftr-course {
      font-size: 10.5pt;
      font-weight: bold;
      color: #000;
    }
    .ftr-year-month {
      font-size: 9pt;
      font-weight: bold;
      color: #222;
      margin-top: 1px;
    }
    .ftr-stats {
      font-size: 8pt;
      color: #333;
      margin-top: 1px;
      font-style: italic;
    }

    .sig-container {
      display: flex;
      gap: 32mm;
    }
    .sig-col {
      min-width: 55mm;
      text-align: left;
    }
    .sig-line {
      border-bottom: 0.75pt dotted #000;
      height: 15px;
      margin-bottom: 3px;
    }
    .sig-name {
      font-size: 8.8pt;
      font-weight: bold;
      color: #000;
    }
    .sig-desig {
      font-size: 7.8pt;
      color: #333;
    }
  </style>
</head>
<body>
  ${toolbar(`Monthly Plan — ${monthNameEn} ${year} (${batch.name})`, pdfHref)}

  <div class="page">
    <div>
      <div class="plan-header">
        <div class="org-line">ජාතික තරුණ සේවා සභාව — NATIONAL YOUTH SERVICES COUNCIL · ${esc(centreName)}</div>
        <h1 class="title-main">Monthly Training Schedule &amp; Lesson Plan</h1>
        <div class="meta-bar">
          <span>COURSE: ICT TECHNICIAN (NVQ LEVEL 4)</span>
          <span>BATCH: ${esc(batch.name)}</span>
          <span>YEAR: ${year}</span>
          <span>MONTH: ${monthNameEn.toUpperCase()} (${monthNameSi})</span>
        </div>
      </div>

      <table class="cal-table">
        <thead>
          <tr>
            <th>Monday</th>
            <th>Tuesday</th>
            <th>Wednesday</th>
            <th>Thursday</th>
            <th>Friday</th>
          </tr>
        </thead>
        <tbody>
          ${weeks.map(week => `
            <tr>
              ${week.map(cell => {
                if (!cell.inMonth) {
                  return `<td class="cell-empty"></td>`;
                }

                if (cell.isHoliday) {
                  return `
                    <td class="cell-holiday">
                      <div class="cell-top">
                        <span class="day-num">${cell.day}</span>
                        <span class="day-hrs">HOLIDAY</span>
                      </div>
                      <div class="holiday-box">
                        ${esc(cell.holidayName)}
                      </div>
                    </td>
                  `;
                }

                if (cell.isClosure) {
                  return `
                    <td class="cell-before">
                      <div class="cell-top">
                        <span class="day-num">${cell.day}</span>
                        <span class="day-hrs">OFF</span>
                      </div>
                      <div style="font-size:8pt;color:#222;font-style:italic;text-align:center;padding-top:6px;">
                        [ ${esc(cell.closureReason || 'Centre Closed')} ]
                      </div>
                    </td>
                  `;
                }

                if (cell.isBeforeStart) {
                  return `
                    <td class="cell-before">
                      <div class="cell-top">
                        <span class="day-num">${cell.day}</span>
                      </div>
                      <div style="font-size:7.5pt;color:#666;font-style:italic;padding-top:4px;">
                        Prior to batch commencement
                      </div>
                    </td>
                  `;
                }

                return `
                  <td>
                    <div class="cell-top">
                      <span class="day-num">${cell.day}</span>
                      ${cell.hours ? `<span class="day-hrs">${cell.hours} Hrs</span>` : ''}
                    </div>
                    <div class="cell-body">
                      ${cell.contentHtml}
                    </div>
                  </td>
                `;
              }).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <div class="plan-footer">
      <div>
        <div class="ftr-course">ICTT – NVQ Level 4 (${esc(batch.name)})</div>
        <div class="ftr-year-month">${monthNameEn} ${year} — ${totals.teachingDays || 0} Teaching Days · ${totals.totalHours || 0} Scheduled Hours</div>
        <div class="ftr-stats">
          Technical Training Centre – Akuressa · National Youth Services Council
        </div>
      </div>

      <div class="sig-container">
        <div class="sig-col">
          <div class="sig-line"></div>
          <div class="sig-name">Prepared by :- ${esc(teacherName || 'Course Instructor')}</div>
          <div class="sig-desig">${esc(teacherDesig)}</div>
        </div>

        <div class="sig-col">
          <div class="sig-line"></div>
          <div class="sig-name">Approved by :- ${esc(approverName || 'Centre In-Charge')}</div>
          <div class="sig-desig">${esc(approverTitle)}</div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

// =====================================================================
// MASTER TRAINING WORK PLAN (GANTT CHART) — NVQ LEVEL 4
// Classic Engineering / TVEC Institutional Schedule Style (A4 & Legal)
// Includes 20mm Left Binding/Punch Gutter
// =====================================================================
function renderWorkPlan({
  batch = {},
  settings = {},
  version = null,
  weeklyHours = 30,
  modules = [],
  gantt = { months: [], weeks: [] },
  totals = {},
  paperSize = 'a4',
  split4 = false,
  mode = 'progress',
  a4Href = '#',
  legalHref = '#',
  split4Href = '#',
  a2Href = '#',
  a1Href = '#',
  progressHref = '#',
  completeHref = '#',
  pdfHref = '#'
}) {
  const normPaper = String(paperSize).toLowerCase();
  const isSplit4 = !!split4;
  const isA1 = normPaper === 'a1';
  const isA2 = normPaper === 'a2';
  const isPoster = isA1 || isA2;
  const isLegal = normPaper === 'legal' || isSplit4;
  const isComplete = String(mode).toLowerCase() === 'complete';

  const getModuleWeekSpan = (m) => {
    const wkNums = Object.keys(m.weeklyHours || {})
      .filter(k => m.weeklyHours[k] && m.weeklyHours[k].planned > 0)
      .map(Number)
      .sort((a, b) => a - b);
    if (!wkNums.length) return '-';
    const first = wkNums[0];
    const last = wkNums[wkNums.length - 1];
    return first === last ? `W${first}` : `W${first} – W${last}`;
  };

  const pageWidthMm = isA1 ? '841mm' : isA2 ? '594mm' : isLegal ? '355.6mm' : '297mm';
  const pageHeightMm = isA1 ? '594mm' : isA2 ? '420mm' : isLegal ? '215.9mm' : '210mm';
  const pageSizeParam = isA1 ? '841mm 594mm' : isA2 ? '594mm 420mm' : isLegal ? '355.6mm 215.9mm' : 'A4 landscape';

  // Dynamic scale multiplier for large classroom posters (A1/A2)
  const scale = isA1 ? 2.5 : isA2 ? 1.75 : 1.0;
  const fontPt = (base) => (base * scale).toFixed(1) + 'pt';
  const dimMm = (base) => (base * scale).toFixed(1) + 'mm';

  const courseName = settings.course_title || 'Information & Communication Technology Technician (ICTT - NVQ Level 4)';
  const teacherName = settings.teacher_name || 'R.Kandawela';
  const teacherDesig = settings.teacher_designation || 'Computer Instructor';
  const approverName = settings.center_in_charge_name || settings.approver_name || DEFAULT_APPROVER;
  const approverTitle = settings.center_in_charge_title || DEFAULT_APPROVER_TITLE;
  const centreSi = settings.centre_name_si || 'තාක්ෂණික පුහුණු මධ්‍යස්ථානය - අකුරැස්ස';
  const centreEn = settings.institute_name || 'Technical Training Centre – Akuressa';

  const allMonths = gantt.months || [];
  const allWeeks = gantt.weeks || [];

  const shortDate = (ymd) => {
    if (!ymd) return '-';
    const [y, m, d] = String(ymd).slice(0, 10).split('-');
    return `${d}.${m}.${y.slice(2)}`;
  };

  // Build sheets configuration (single full page or 2x2 poster puzzle: 4 quadrants)
  let sheets = [];
  if (isSplit4) {
    const halfWeeksIdx = Math.ceil(allWeeks.length / 2);
    const leftWeeks = allWeeks.slice(0, halfWeeksIdx);
    const rightWeeks = allWeeks.slice(halfWeeksIdx);

    const halfModsIdx = Math.ceil(modules.length / 2);
    const topModules = modules.slice(0, halfModsIdx);
    const bottomModules = modules.slice(halfModsIdx);

    // Group weeks into months for left and right
    const makeMonths = (subWeeks) => {
      const res = [];
      let curMonth = null;
      for (const w of subWeeks) {
        if (!curMonth || curMonth.monthKey !== w.monthKey) {
          curMonth = {
            monthKey: w.monthKey,
            label: w.monthLabel,
            weeksCount: 0,
            plannedHours: 0
          };
          res.push(curMonth);
        }
        curMonth.weeksCount++;
        curMonth.plannedHours = Math.round(((curMonth.plannedHours || 0) + (w.plannedHours || 0)) * 10) / 10;
      }
      return res;
    };

    const leftMonths = makeMonths(leftWeeks);
    const rightMonths = makeMonths(rightWeeks);

    sheets = [
      {
        partNo: 1,
        title: 'TOP-LEFT [1/4] — Paste Top Left',
        side: 'left',
        rowPart: 'top',
        weeks: leftWeeks,
        months: leftMonths,
        modules: topModules,
        modOffset: 0,
        showMasthead: true,
        showThead: true,
        showTfoot: false,
        showFooter: false
      },
      {
        partNo: 2,
        title: 'TOP-RIGHT [2/4] — Paste Top Right',
        side: 'right',
        rowPart: 'top',
        weeks: rightWeeks,
        months: rightMonths,
        modules: topModules,
        modOffset: 0,
        showMasthead: true,
        showThead: true,
        showTfoot: false,
        showFooter: false
      },
      {
        partNo: 3,
        title: 'BOTTOM-LEFT [3/4] — Paste Bottom Left',
        side: 'left',
        rowPart: 'bottom',
        weeks: leftWeeks,
        months: leftMonths,
        modules: bottomModules,
        modOffset: halfModsIdx,
        showMasthead: false,
        showThead: false,
        showTfoot: true,
        showFooter: true
      },
      {
        partNo: 4,
        title: 'BOTTOM-RIGHT [4/4] — Paste Bottom Right',
        side: 'right',
        rowPart: 'bottom',
        weeks: rightWeeks,
        months: rightMonths,
        modules: bottomModules,
        modOffset: halfModsIdx,
        showMasthead: false,
        showThead: false,
        showTfoot: true,
        showFooter: true
      }
    ];
  } else {
    sheets.push({
      partNo: 1,
      title: 'Full Chart',
      side: 'full',
      rowPart: 'full',
      weeks: allWeeks,
      months: allMonths,
      modules,
      modOffset: 0,
      showMasthead: true,
      showThead: true,
      showTfoot: true,
      showFooter: true
    });
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Master Training Work Plan (Gantt Chart) — ${esc(batch.name)} (${isA1 ? 'A1 Poster' : isA2 ? 'A2 Poster' : isLegal ? 'Legal' : 'A4'})</title>
  <style>
    /* Print margins & page dimensions */
    @page {
      size: ${pageSizeParam};
      margin: ${isPoster ? '15mm 15mm 15mm 20mm' : '8mm 8mm 8mm 20mm'};
    }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      margin: 0;
      padding: 0;
      color: #000;
      font-family: 'Book Antiqua', 'Georgia', 'Times New Roman', 'Iskoola Pota', serif;
      font-size: ${fontPt(isLegal ? 8 : 7.2)};
    }
    ${TOOLBAR_CSS}
    .sheet {
      width: 100%;
      break-after: page;
      page-break-after: always;
    }
    .sheet:last-of-type {
      break-after: auto;
      page-break-after: auto;
    }
    @media screen {
      .sheet {
        width: ${pageWidthMm};
        min-height: ${pageHeightMm};
        padding: ${isPoster ? '15mm 15mm 15mm 20mm' : '8mm 8mm 8mm 20mm'};
      }
    }

    /* Classic Official Title Masthead */
    .wp-masthead {
      text-align: center;
      border-bottom: ${isPoster ? '3pt' : '2pt'} double #000;
      padding-bottom: ${dimMm(4)};
      margin-bottom: ${dimMm(5)};
    }
    .wp-masthead .org-title {
      font-size: ${fontPt(isLegal ? 11 : 10)};
      font-weight: bold;
      letter-spacing: 0.4px;
      color: #000;
    }
    .wp-masthead .doc-title {
      font-size: ${fontPt(isLegal ? 13.5 : 12.5)};
      font-weight: bold;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      margin: ${dimMm(1)} 0;
      text-decoration: underline;
      text-underline-offset: 2.5px;
    }
    .wp-masthead .course-sub {
      font-size: ${fontPt(isLegal ? 8.8 : 8)};
      font-weight: bold;
      color: #222;
    }

    /* Formal Bordered Specification Strip */
    .wp-spec-strip {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: ${dimMm(5)};
      font-family: 'Times New Roman', Times, serif;
      font-size: ${fontPt(isLegal ? 8 : 7.3)};
    }
    .wp-spec-strip td {
      border: ${isPoster ? '1.2pt' : '0.75pt'} solid #000;
      padding: ${dimMm(2.5)} ${dimMm(6)};
      background: #fafafa;
    }
    .wp-spec-strip td strong {
      font-weight: bold;
      color: #000;
    }

    /* Classic Gantt Schedule Table */
    .gantt-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-family: 'Calibri', 'Arial', sans-serif;
    }
    .gantt-table th, .gantt-table td {
      border: ${isPoster ? '1.2pt' : '0.75pt'} solid #111;
      padding: ${dimMm(isLegal ? 2.5 : 2)} ${dimMm(isLegal ? 3 : 2)};
      vertical-align: middle;
      overflow: hidden;
    }
    .sheet-right-tile .col-no,
    .sheet-right-tile .col-code,
    .sheet-right-tile .col-title,
    .sheet-right-tile .col-hrs,
    .sheet-right-tile .col-done,
    .sheet-right-tile .col-dates,
    .sheet-right-tile .col-days {
      display: none !important;
    }
    .sheet-right-tile .tot-label-cell {
      display: none !important;
    }
    .gantt-table thead th {
      background: #eaecef;
      color: #000;
      font-family: 'Times New Roman', Times, serif;
      font-weight: bold;
      text-align: center;
      font-size: ${fontPt(isLegal ? 7.4 : 6.6)};
      line-height: 1.15;
    }
    .gantt-table thead tr.month-row th.month-hdr {
      background: #d5d9e0;
      color: #000;
      font-size: ${fontPt(isLegal ? 7.8 : 7)};
      text-transform: uppercase;
      letter-spacing: 0.3px;
      padding: ${dimMm(2.5)} ${dimMm(2)};
      border-left: ${isPoster ? '2pt' : '1.2pt'} solid #000;
    }
    .gantt-table thead tr.week-row th.wk-hdr {
      background: #f3f4f6;
      font-family: 'Times New Roman', Times, serif;
      font-size: ${fontPt(isLegal ? 6.4 : 5.8)};
      padding: ${dimMm(1.5)} ${dimMm(1)};
    }
    .gantt-table thead tr.week-row th.wk-hdr.month-start {
      border-left: ${isPoster ? '2pt' : '1.2pt'} solid #000;
    }
    .wk-dates {
      display: block;
      font-size: ${fontPt(isLegal ? 5.2 : 4.6)};
      font-weight: normal;
      color: #222;
      white-space: nowrap;
    }

    .col-no { width: ${dimMm(5.5)}; text-align: center; font-weight: bold; font-family: 'Times New Roman', serif; }
    .col-code { width: ${dimMm(isLegal ? 12 : 10.5)}; text-align: center; font-weight: bold; font-family: 'Times New Roman', serif; }
    .col-title { width: ${dimMm(isLegal ? 60 : 47)}; text-align: left; }
    .col-hrs { width: ${dimMm(isLegal ? 15 : 13.5)}; text-align: center; font-family: 'Times New Roman', serif; font-size: ${fontPt(isLegal ? 7 : 6.3)}; }
    .col-done { width: ${dimMm(isLegal ? 10 : 8.8)}; text-align: center; font-weight: bold; font-family: 'Times New Roman', serif; }
    .col-dates { width: ${dimMm(isLegal ? 22 : 19.5)}; text-align: center; font-family: 'Times New Roman', serif; font-size: ${fontPt(isLegal ? 6.5 : 5.8)}; white-space: nowrap; }
    .col-days { width: ${dimMm(isLegal ? 7.5 : 6.5)}; text-align: center; font-weight: bold; font-family: 'Times New Roman', serif; }

    .mod-title-main {
      font-family: 'Book Antiqua', 'Times New Roman', serif;
      font-weight: bold;
      color: #000;
      font-size: ${fontPt(isLegal ? 7.6 : 6.8)};
      line-height: 1.15;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mod-sub-meta {
      font-family: 'Times New Roman', serif;
      font-style: italic;
      font-size: ${fontPt(isLegal ? 6 : 5.4)};
      color: #333;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .g-cell {
      padding: ${dimMm(1.2)} !important;
      text-align: center;
      position: relative;
      height: ${dimMm(isLegal ? 7.4 : 6.7)};
    }
    .g-cell.month-start {
      border-left: ${isPoster ? '2pt' : '1.2pt'} solid #000;
    }

    /* Gantt Bars */
    .g-bar {
      width: 100%;
      height: 100%;
      min-height: ${dimMm(isLegal ? 5.4 : 4.8)};
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: 'Times New Roman', Times, serif;
      font-size: ${fontPt(isLegal ? 6.3 : 5.5)};
      font-weight: bold;
      line-height: 1;
    }
    .g-bar-done {
      background: #2c3e35;
      color: #ffffff;
      border: ${isPoster ? '1pt' : '0.75pt'} solid #000;
    }
    .g-bar-partial {
      background: repeating-linear-gradient(
        -45deg,
        #d1d5db,
        #d1d5db 3px,
        #ffffff 3px,
        #ffffff 6px
      );
      color: #000;
      border: ${isPoster ? '1.5pt' : '1pt'} solid #000;
    }
    .g-bar-planned {
      background: #dfe3e8;
      color: #000;
      border: ${isPoster ? '1pt' : '0.75pt'} solid #222;
    }

    .tot-row td {
      background: #eaecef;
      font-family: 'Times New Roman', Times, serif;
      font-weight: bold;
      font-size: ${fontPt(isLegal ? 7 : 6.2)};
      text-align: center;
      border-top: ${isPoster ? '2pt' : '1.2pt'} solid #000;
      border-bottom: ${isPoster ? '2pt' : '1.2pt'} solid #000;
    }

    .wp-footer {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-top: ${dimMm(7)};
      padding-top: ${dimMm(5)};
      font-family: 'Book Antiqua', 'Times New Roman', serif;
      font-size: ${fontPt(isLegal ? 8 : 7.3)};
    }
    .legend-items {
      display: flex;
      align-items: center;
      gap: ${dimMm(14)};
      font-weight: bold;
    }
    .lg-box {
      display: inline-block;
      width: ${dimMm(13)};
      height: ${dimMm(9)};
      vertical-align: middle;
      margin-right: ${dimMm(4)};
    }
    .sig-row {
      display: flex;
      gap: ${dimMm(28)};
    }
    .sig-block {
      min-width: ${dimMm(55)};
    }
    .sig-line {
      border-bottom: ${isPoster ? '1.2pt' : '0.75pt'} dotted #000;
      height: ${dimMm(15)};
      margin-bottom: ${dimMm(3)};
    }
  </style>
</head>
<body>
  <div class="no-print no-print-bar">
    <div>
      <strong>${isComplete ? 'Complete Course Master Work Plan (Classroom Wall Display — Weeks Only)' : `Master Training Work Plan (Gantt Chart) — ${esc(batch.name)}`}</strong>
      <span style="margin-left:10px;background:#1e293b;padding:3px 8px;border-radius:4px;font-size:11px;color:#cbd5e1;">
        ${isA1 ? 'A1 Classroom Poster (841 × 594mm) · High-Res Wall Display' : isA2 ? 'A2 Large Board Poster (594 × 420mm) · High-Res Wall Display' : isSplit4 ? '4 Legal Landscape Pages (Tile / Combine) · 20mm Left Gutter' : isLegal ? 'Legal Landscape (355.6 × 215.9mm) · 20mm Left Gutter' : 'A4 Landscape (297 × 210mm) · 20mm Left Gutter'}
      </span>
    </div>
    <div style="display:flex;align-items:center;flex-wrap:wrap;gap:2px;">
      <a href="${progressHref}" class="btn ${!isComplete ? '' : 'btn-secondary'}" style="${!isComplete ? 'background:#2563eb;' : ''}" title="Show ongoing batch progression with dates & months">
        📊 Ongoing Progress
      </a>
      <a href="${completeHref}" class="btn ${isComplete ? '' : 'btn-secondary'}" style="${isComplete ? 'background:#7c3aed;' : ''}" title="Complete Master Classroom Chart (Weeks Only — No Year or Month)">
        🏛️ Complete Plan (Weeks Only)
      </a>
      <span style="margin:0 6px;color:#475569;">|</span>
      <a href="${a4Href}" class="btn ${normPaper === 'a4' && !isSplit4 ? '' : 'btn-secondary'}" style="${normPaper === 'a4' && !isSplit4 ? 'background:#059669;' : ''}">
        A4
      </a>
      <a href="${legalHref}" class="btn ${normPaper === 'legal' && !isSplit4 ? '' : 'btn-secondary'}" style="${normPaper === 'legal' && !isSplit4 ? 'background:#059669;' : ''}">
        Legal
      </a>
      <a href="${split4Href}" class="btn ${isSplit4 ? '' : 'btn-secondary'}" style="${isSplit4 ? 'background:#059669;' : ''}">
        4 × Legal (2×2)
      </a>
      <a href="${a2Href}" class="btn ${isA2 ? '' : 'btn-secondary'}" style="${isA2 ? 'background:#059669;' : ''}">
        🖼️ A2 Poster
      </a>
      <a href="${a1Href}" class="btn ${isA1 ? '' : 'btn-secondary'}" style="${isA1 ? 'background:#059669;' : ''}">
        🏛️ A1 Poster
      </a>
      <button class="btn btn-secondary" onclick="window.print()">🖨️ Print</button>
      <a href="${pdfHref}" class="btn">⬇️ Download PDF</a>
    </div>
  </div>

  ${sheets.map((sh) => {
    const sWeeks = sh.weeks;
    const sMonths = sh.months;
    const sModules = sh.modules;
    const isRightTile = isSplit4 && sh.side === 'right';
    const isBottomTile = isSplit4 && sh.rowPart === 'bottom';
    const sheetPlannedHrs = sWeeks.reduce((acc, w) => acc + (w.plannedHours || 0), 0);
    const firstWkNo = sWeeks[0]?.weekNo || 1;
    const lastWkNo = sWeeks[sWeeks.length - 1]?.weekNo || sWeeks.length;

    return `
  <section class="sheet ${isSplit4 ? 'sheet-puzzle' : ''} ${isRightTile ? 'sheet-right-tile' : ''}">
    ${isSplit4 ? `
    <div class="puzzle-banner no-print-puzzle" style="background:#0f172a;color:#f8fafc;padding:3px 10px;font-size:7.5pt;font-family:sans-serif;margin-bottom:4px;display:flex;justify-content:space-between;border:1pt solid #000;">
      <span>🧩 <strong>${sh.title}</strong> (Part ${sh.partNo} of 4)</span>
      <span style="color:#94a3b8;">${isRightTile ? '✂️ Join left edge to Part ' + (sh.partNo - 1) : '✂️ Join right edge to Part ' + (sh.partNo + 1)}</span>
    </div>
    ` : ''}

    ${(!isSplit4 || (!isRightTile && !isBottomTile)) ? `
    <div class="wp-masthead">
      <div class="org-title">ජාතික තරුණ සේවා සභාව — NATIONAL YOUTH SERVICES COUNCIL · ${esc(centreSi)} (${esc(centreEn)})</div>
      <div class="doc-title">පුහුණු ක්‍රියාකාරී සැලැස්ම — MASTER TRAINING WORK PLAN &amp; GANTT SCHEDULE</div>
      <div class="course-sub">${esc(courseName)} · National Competency Standard (NCS: ${esc(batch.ncs_code || 'K72S004')})</div>
    </div>

    ${isComplete ? `
    <table class="wp-spec-strip">
      <tr>
        <td><strong>Course :-</strong> ICT Technician (NVQ Level 4)</td>
        <td><strong>Competency Standard :-</strong> NCS: ${esc(batch.ncs_code || 'K72S004')}</td>
        <td><strong>Total Curriculum :-</strong> ${fmtHours(totals.curriculumHours || 720)} Hours (16 Modules)</td>
        <td><strong>Course Duration :-</strong> ${allWeeks.length} Weeks (${totals.teachingDays || 0} Training Days)</td>
        <td><strong>Weekly Schedule :-</strong> ${weeklyHours || 30} Hours / Week</td>
        <td><strong>Instructor :-</strong> ${esc(teacherName)}</td>
      </tr>
    </table>
    ` : `
    <table class="wp-spec-strip">
      <tr>
        <td><strong>Batch / Intake :-</strong> ${esc(batch.name)}</td>
        <td><strong>Commencement :-</strong> ${esc(totals.startDate || batch.start_date)}</td>
        <td><strong>Completion :-</strong> ${esc(totals.endDate || '-')}</td>
        <td><strong>Duration :-</strong> ${ fmtHours(totals.curriculumHours || 720) } Hours (${totals.teachingDays || 0} Days / ${allWeeks.length} Weeks)</td>
        <td><strong>Delivered to Date :-</strong> ${fmtHours(totals.delivered || 0)} Hours</td>
        <td><strong>Instructor :-</strong> ${esc(teacherName)}</td>
      </tr>
    </table>
    `}
    ` : isSplit4 && isRightTile && !isBottomTile ? `
    <!-- Top-Right puzzle placeholder to align row heights exactly with Top-Left -->
    <div class="wp-masthead-placeholder" style="height: 18mm; border-bottom: 2pt double #000; margin-bottom: 5px; display: flex; align-items: center; justify-content: flex-end; padding-right: 5mm;">
      <span style="font-size: 9pt; font-weight: bold; color: #475569;">[ PUZZLE TILE 2 / 4 — TOP-RIGHT ]</span>
    </div>
    <div class="wp-spec-strip-placeholder" style="height: 7.5mm; border: 0.75pt solid #000; background: #fafafa; margin-bottom: 5px; display: flex; align-items: center; justify-content: flex-end; padding-right: 5mm;">
      <span style="font-size: 7.5pt; color: #475569;">Attach left edge to Tile 1 (Weeks 1–${sh.weeks[0]?.weekNo - 1 || 13})</span>
    </div>
    ` : ''}

    <table class="gantt-table">
      <thead>
        <tr class="month-row">
          <th rowspan="2" class="col-no">No</th>
          <th rowspan="2" class="col-code">Unit Code</th>
          <th rowspan="2" class="col-title">Competency Unit / Module Title &amp; Tasks</th>
          <th rowspan="2" class="col-hrs">Hours<br><span style="font-weight:normal;font-size:${fontPt(5.5)};">(T+P=Tot)</span></th>
          ${!isComplete ? `<th rowspan="2" class="col-done">Taught<br><span style="font-weight:normal;font-size:${fontPt(5.5)};">(Hrs)</span></th>` : ''}
          <th rowspan="2" class="col-dates">${isComplete ? `Scheduled Weeks<br><span style="font-weight:normal;font-size:${fontPt(5.5)};">(Week Span)</span>` : `Scheduled Period<br><span style="font-weight:normal;font-size:${fontPt(5.5)};">(From – To)</span>`}</th>
          <th rowspan="2" class="col-days">Days</th>
          ${isComplete ? `
            <th colspan="${sWeeks.length}" class="month-hdr">
              WEEKLY TRAINING SCHEDULE — WEEKS W${firstWkNo} TO W${lastWkNo} (${fmtHours(sheetPlannedHrs)} HOURS)
            </th>
          ` : sMonths.map(m => `
            <th colspan="${m.weeksCount}" class="month-hdr">
              ${esc(m.label)} (${fmtHours(m.plannedHours)}h)
            </th>
          `).join('')}
        </tr>
        <tr class="week-row">
          ${sWeeks.map((w, wIdx) => {
            const isBlockStart = isComplete ? (wIdx === 0 || (w.weekNo - 1) % 4 === 0) : (w.weekInMonth === 1);
            return `
            <th class="wk-hdr ${isBlockStart ? 'month-start' : ''}" title="Week ${w.weekNo} (${w.plannedHours}h)">
              W${isComplete ? w.weekNo : w.weekInMonth}
              ${!isComplete ? `<span class="wk-dates">${esc(w.monday.slice(8, 10))}–${esc(w.friday.slice(8, 10))}</span>` : ''}
            </th>
          `;
          }).join('')}
        </tr>
      </thead>
      <tbody>
        ${sModules.map((m, idx) => {
          const taskList = (m.tasks || []).map(t => t.code).join(', ');
          const realIdx = (sh.modOffset || 0) + idx + 1;
          return `
            <tr>
              <td class="col-no">${realIdx}</td>
              <td class="col-code">${esc(m.code)}</td>
              <td class="col-title">
                <div class="mod-title-main">${esc(m.unit_title || m.title)}</div>
                <div class="mod-sub-meta">
                  ${taskList ? `Tasks: ${esc(taskList)} · ` : ''}${(m.sessions || []).length} Lesson Sessions
                </div>
              </td>
              <td class="col-hrs">
                ${fmtHours(m.theory_hours)}+${fmtHours(m.practical_hours)}=<strong>${fmtHours(m.total_hours)}</strong>
              </td>
              ${!isComplete ? `
              <td class="col-done">
                ${fmtHours(m.deliveredHours)}
              </td>
              ` : ''}
              <td class="col-dates">
                ${isComplete ? getModuleWeekSpan(m) : `${shortDate(m.firstDate)} – ${shortDate(m.lastDate)}`}
              </td>
              <td class="col-days">${m.days || 0}</td>
              ${sWeeks.map((w, wIdx) => {
                const cell = m.weeklyHours && m.weeklyHours[w.weekNo];
                const isBlockStart = isComplete ? (wIdx === 0 || (w.weekNo - 1) % 4 === 0) : (w.weekInMonth === 1);
                if (!cell || !cell.planned) {
                  return `<td class="g-cell ${isBlockStart ? 'month-start' : ''}"></td>`;
                }
                const isDone = isComplete ? true : (cell.delivered >= cell.planned && cell.planned > 0);
                const isPartial = !isComplete && !isDone && cell.delivered > 0;
                const barCls = isDone ? 'g-bar-done' : isPartial ? 'g-bar-partial' : 'g-bar-planned';
                return `
                  <td class="g-cell ${isBlockStart ? 'month-start' : ''}">
                    <div class="g-bar ${barCls}" title="${m.code} · Week W${w.weekNo}: ${cell.planned}h">
                      ${fmtHours(cell.planned)}
                    </div>
                  </td>
                `;
              }).join('')}
            </tr>
          `;
        }).join('')}
        <tr class="tot-row">
          <td colspan="3" class="tot-label-cell" style="text-align:right;padding-right:8px;">${sh.rowPart === 'top' ? 'PARTIAL SUB-TOTAL (HOURS) :-' : 'TOTAL CURRICULUM HOURS :-'}</td>
          <td class="col-hrs">${fmtHours(totals.curriculumHours || 720)}</td>
          ${!isComplete ? `<td class="col-done">${fmtHours(totals.delivered || 0)}</td>` : ''}
          <td class="col-dates">${isComplete ? `W1 – W${allWeeks.length}` : `${shortDate(totals.startDate)} – ${shortDate(totals.endDate)}`}</td>
          <td class="col-days">${totals.teachingDays || 0}</td>
          ${sWeeks.map((w, wIdx) => {
            const isBlockStart = isComplete ? (wIdx === 0 || (w.weekNo - 1) % 4 === 0) : (w.weekInMonth === 1);
            return `
            <td class="${isBlockStart ? 'g-cell month-start' : ''}" style="font-size:${fontPt(isLegal ? 6 : 5.3)};padding:1px;">
              ${w.plannedHours ? `${fmtHours(w.plannedHours)}` : '-'}
            </td>
          `;
          }).join('')}
        </tr>
      </tbody>
    </table>

    ${(!isSplit4 || isBottomTile) ? `
    <div class="wp-footer">
      <div>
        ${!isRightTile ? (isComplete ? `
        <div class="legend-items">
          <span>Legend :-</span>
          <span><span class="lg-box" style="background:#2c3e35;border:0.75pt solid #000;"></span>Allocated Weekly Training Hours (Hrs / Week)</span>
        </div>
        <div style="margin-top:2px;color:#333;font-size:${fontPt(6.6)};font-style:italic;">
          * Official Complete Master Training Work Plan — Reusable Classroom Display (Weeks W1 to W${allWeeks.length}).
        </div>
        ` : `
        <div class="legend-items">
          <span>Legend :-</span>
          <span><span class="lg-box" style="background:#2c3e35;border:0.75pt solid #000;"></span>Completed / Taught Week</span>
          <span><span class="lg-box" style="background:repeating-linear-gradient(-45deg,#d1d5db,#d1d5db 2px,#fff 2px,#fff 4px);border:0.75pt solid #000;"></span>In Progress (Partial)</span>
          <span><span class="lg-box" style="background:#dfe3e8;border:0.75pt solid #222;"></span>Planned Schedule</span>
        </div>
        <div style="margin-top:2px;color:#333;font-size:${fontPt(6.6)};font-style:italic;">
          * Synchronized with Master Lesson Plan, Timetable, and Public Holidays.
        </div>
        `) : `
        <div style="color:#64748b;font-size:${fontPt(7)};">[ Tile 4 / 4 — Bottom-Right ]</div>
        `}
      </div>

      <div class="sig-row">
        ${!isRightTile ? `
        <div class="sig-block">
          <div class="sig-line"></div>
          <div><strong>Prepared by :-</strong> ${esc(teacherName)}</div>
          <div style="font-size:${fontPt(6.8)};color:#333;">${esc(teacherDesig)}</div>
        </div>
        ` : `
        <div class="sig-block">
          <div class="sig-line"></div>
          <div><strong>Approved by :-</strong> ${esc(approverName)}</div>
          <div style="font-size:${fontPt(6.8)};color:#333;">${esc(approverTitle)}</div>
        </div>
        `}
      </div>
    </div>
    ` : ''}
  </section>
    `;
  }).join('')}
</body>
</html>`;
}

// =====================================================================
// BATCH MONTHLY CALENDAR TIMETABLE (Multiple Months in 1 Document)
// Classic Institutional 5-Column Grid (Monday - Friday) with 20mm Gutter
// =====================================================================
function renderBatchMonthlyCalendarPlan({
  monthsData = [],
  batch = {},
  settings = {},
  pdfHref = '#',
  titleLabel = 'Monthly Timetables'
}) {
  const teacherName = settings.teacher_name || 'R.Kandawela';
  const teacherDesig = settings.teacher_designation || 'Computer Instructor';
  const approverName = settings.center_in_charge_name || settings.approver_name || DEFAULT_APPROVER;
  const approverTitle = settings.approver_title || DEFAULT_APPROVER_TITLE;
  const centreName = settings.centre_name_si || settings.form_centre_si || 'තාක්ෂණික පුහුණු මධ්‍යස්ථානය - අකුරැස්ස';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${esc(titleLabel)} — ${esc(batch.name)} (${monthsData.length} Months)</title>
  <style>
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    @page {
      size: A4 landscape;
      margin: 8mm 10mm 8mm 20mm;
    }
    body {
      font-family: 'Book Antiqua', 'Georgia', 'Times New Roman', 'Iskoola Pota', serif;
      margin: 0;
      padding: 0;
      color: #000;
      font-size: 8.5pt;
    }
    .page {
      width: 297mm;
      min-height: 210mm;
      margin: 14px auto;
      background: #fff;
      padding: 8mm 10mm 8mm 20mm;
      box-shadow: 0 4px 18px rgba(0,0,0,0.22);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      page-break-after: always;
      break-after: page;
    }
    .page:last-of-type {
      page-break-after: auto;
      break-after: auto;
    }
    @media print {
      body { background: #fff; }
      .page {
        width: 100%;
        min-height: auto;
        margin: 0;
        padding: 0;
        box-shadow: none;
      }
      .no-print { display: none !important; }
      thead { display: table-header-group; }
      tr { break-inside: avoid; }
    }
    ${TOOLBAR_CSS}

    .plan-header { margin-bottom: 5px; text-align: center; }
    .plan-header .org-line { font-size: 10.5pt; font-weight: bold; color: #111; letter-spacing: 0.3px; }
    .plan-header .title-main {
      font-size: 15.5pt; font-weight: bold; letter-spacing: 1px; text-transform: uppercase;
      color: #000; margin: 2px 0 4px 0; text-decoration: underline; text-underline-offset: 3px;
    }
    .meta-bar {
      display: flex; justify-content: space-between; align-items: center;
      padding: 3.5px 10px; border-top: 1.5pt solid #000; border-bottom: 1pt solid #000;
      font-size: 9.8pt; font-weight: bold; color: #000; background: #f5f5f5;
    }
    .cal-table { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 4px; margin-bottom: 5px; }
    .cal-table th {
      background: #eaecef; color: #000; border: 1pt solid #000; padding: 5px 4px;
      font-size: 10pt; font-weight: bold; text-align: center; width: 20%;
      text-transform: uppercase; letter-spacing: 0.5px;
    }
    .cal-table td {
      border: 1pt solid #111; vertical-align: top; padding: 4px 5px;
      height: 24.5mm; overflow: hidden; background: #ffffff;
    }
    .cell-empty { background: #f9fafb !important; border: 1pt solid #888 !important; }
    .cell-before { background: #fafafa; color: #555; }
    .cell-top {
      display: flex; justify-content: space-between; align-items: baseline;
      margin-bottom: 3px; border-bottom: 0.6pt dotted #666; padding-bottom: 1.5px;
    }
    .day-num { font-family: 'Times New Roman', Times, serif; font-size: 10.5pt; font-weight: bold; color: #000; line-height: 1; }
    .day-hrs {
      font-family: 'Times New Roman', Times, serif; font-size: 7.8pt; font-weight: bold;
      color: #111; border: 0.5pt solid #444; padding: 0.5px 4px; background: #f3f4f6; line-height: 1.1;
    }
    .cell-body { font-size: 7.8pt; line-height: 1.24; color: #000; font-family: 'Calibri', 'Segoe UI', 'Iskoola Pota', sans-serif; }
    .topic-line { margin-bottom: 2.5px; font-weight: 500; }
    .topic-line strong { color: #000; }
    .tag-act, .tag-assign, .tag-software { font-style: italic; font-weight: bold; font-size: 7pt; color: #222; }
    .cell-holiday { background: #f3f4f6 !important; }
    .holiday-box {
      color: #000; font-family: 'Book Antiqua', 'Times New Roman', serif; font-weight: bold;
      font-style: italic; font-size: 8.5pt; line-height: 1.3; margin-top: 6px;
      text-align: center; padding: 4px 3px; border: 0.5pt dashed #555; background: #fff;
    }
    .plan-footer {
      display: flex; justify-content: space-between; align-items: flex-end;
      padding-top: 5px; border-top: 1.5pt double #000; margin-top: 3px; font-size: 8.8pt;
    }
    .ftr-course { font-size: 10.5pt; font-weight: bold; color: #000; }
    .ftr-year-month { font-size: 9pt; font-weight: bold; color: #222; margin-top: 1px; }
    .ftr-stats { font-size: 8pt; color: #333; margin-top: 1px; font-style: italic; }
    .sig-container { display: flex; gap: 32mm; }
    .sig-col { min-width: 55mm; text-align: left; }
    .sig-line { border-bottom: 0.75pt dotted #000; height: 15px; margin-bottom: 3px; }
    .sig-name { font-size: 8.8pt; font-weight: bold; color: #000; }
    .sig-desig { font-size: 7.8pt; color: #333; }
  </style>
</head>
<body>
  ${toolbar(`${titleLabel} — ${batch.name} (${monthsData.length} Months)`, pdfHref)}

  ${monthsData.map(item => {
    const { year, month, weeks = [], totals = {} } = item;
    const mIdx = Math.max(0, Math.min(11, Number(month) - 1));
    const monthNameEn = MONTH_NAMES_EN[mIdx];
    const monthNameSi = MONTH_NAMES_SI[mIdx];
    return `
      <div class="page">
        <div>
          <div class="plan-header">
            <div class="org-line">ජාතික තරුණ සේවා සභාව — NATIONAL YOUTH SERVICES COUNCIL · ${esc(centreName)}</div>
            <h1 class="title-main">Monthly Training Schedule &amp; Lesson Plan</h1>
            <div class="meta-bar">
              <span>COURSE: ICT TECHNICIAN (NVQ LEVEL 4)</span>
              <span>BATCH: ${esc(batch.name)}</span>
              <span>YEAR: ${year}</span>
              <span>MONTH: ${monthNameEn.toUpperCase()} (${monthNameSi})</span>
            </div>
          </div>

          <table class="cal-table">
            <thead>
              <tr>
                <th>Monday</th>
                <th>Tuesday</th>
                <th>Wednesday</th>
                <th>Thursday</th>
                <th>Friday</th>
              </tr>
            </thead>
            <tbody>
              ${weeks.map(week => `
                <tr>
                  ${week.map(cell => {
                    if (!cell.inMonth) return `<td class="cell-empty"></td>`;
                    if (cell.isHoliday) {
                      return `
                        <td class="cell-holiday">
                          <div class="cell-top">
                            <span class="day-num">${cell.day}</span>
                            <span class="day-hrs">HOLIDAY</span>
                          </div>
                          <div class="holiday-box">${esc(cell.holidayName)}</div>
                        </td>
                      `;
                    }
                    if (cell.isClosure) {
                      return `
                        <td class="cell-before">
                          <div class="cell-top">
                            <span class="day-num">${cell.day}</span>
                            <span class="day-hrs">OFF</span>
                          </div>
                          <div style="font-size:8pt;color:#222;font-style:italic;text-align:center;padding-top:6px;">
                            [ ${esc(cell.closureReason || 'Centre Closed')} ]
                          </div>
                        </td>
                      `;
                    }
                    if (cell.isBeforeStart) {
                      return `
                        <td class="cell-before">
                          <div class="cell-top"><span class="day-num">${cell.day}</span></div>
                          <div style="font-size:7.5pt;color:#666;font-style:italic;padding-top:4px;">
                            Prior to batch commencement
                          </div>
                        </td>
                      `;
                    }
                    return `
                      <td>
                        <div class="cell-top">
                          <span class="day-num">${cell.day}</span>
                          ${cell.hours ? `<span class="day-hrs">${cell.hours} Hrs</span>` : ''}
                        </div>
                        <div class="cell-body">${cell.contentHtml}</div>
                      </td>
                    `;
                  }).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div class="plan-footer">
          <div>
            <div class="ftr-course">ICTT – NVQ Level 4 (${esc(batch.name)})</div>
            <div class="ftr-year-month">${monthNameEn} ${year} — ${totals.teachingDays || 0} Teaching Days · ${totals.totalHours || 0} Scheduled Hours</div>
            <div class="ftr-stats">Technical Training Centre – Akuressa · National Youth Services Council</div>
          </div>

          <div class="sig-container">
            <div class="sig-col">
              <div class="sig-line"></div>
              <div class="sig-name">Prepared by :- ${esc(teacherName || 'Course Instructor')}</div>
              <div class="sig-desig">${esc(teacherDesig)}</div>
            </div>
            <div class="sig-col">
              <div class="sig-line"></div>
              <div class="sig-name">Approved by :- ${esc(approverName || 'Centre In-Charge')}</div>
              <div class="sig-desig">${esc(approverTitle)}</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('')}
</body>
</html>`;
}

// =====================================================================
// MONTHLY STUDENT ATTENDANCE REGISTER (Single or Multi-Month Batch)
// Classic Institutional Register Style (A4 & Legal Landscape)
// Includes 20mm Left Binding/Punch Gutter
// =====================================================================
function renderMonthlyAttendance({
  monthsData = [],
  batch = {},
  settings = {},
  paperSize = 'a4',
  a4Href = '#',
  legalHref = '#',
  pdfHref = '#',
  titleLabel = 'Monthly Attendance Register'
}) {
  const isLegal = String(paperSize).toLowerCase() === 'legal';
  const pageWidthMm = isLegal ? '355.6mm' : '297mm';
  const pageHeightMm = isLegal ? '215.9mm' : '210mm';

  const courseName = settings.course_title || 'Information & Communication Technology Technician (ICTT - NVQ Level 4)';
  const teacherName = settings.teacher_name || 'R.Kandawela';
  const teacherDesig = settings.teacher_designation || 'Computer Instructor';
  const approverName = settings.center_in_charge_name || settings.approver_name || DEFAULT_APPROVER;
  const approverTitle = settings.center_in_charge_title || DEFAULT_APPROVER_TITLE;
  const centreSi = settings.centre_name_si || 'තාක්ෂණික පුහුණු මධ්‍යස්ථානය - අකුරැස්ස';
  const centreEn = settings.institute_name || 'Technical Training Centre – Akuressa';

  const DOW_SHORT = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${esc(titleLabel)} — ${esc(batch.name)} (${isLegal ? 'Legal' : 'A4'})</title>
  <style>
    /* 20mm left binding/punch gutter */
    @page {
      size: ${isLegal ? '355.6mm 215.9mm' : 'A4 landscape'};
      margin: 8mm 8mm 8mm 20mm;
    }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      margin: 0;
      padding: 0;
      color: #000;
      font-family: 'Book Antiqua', 'Georgia', 'Times New Roman', 'Iskoola Pota', serif;
      font-size: ${isLegal ? '8pt' : '7.2pt'};
    }
    ${TOOLBAR_CSS}
    .att-sheet {
      width: 100%;
      page-break-after: always;
      break-after: page;
    }
    .att-sheet:last-of-type {
      page-break-after: auto;
      break-after: auto;
    }
    @media screen {
      .att-sheet {
        width: ${pageWidthMm};
        min-height: ${pageHeightMm};
        margin: 14px auto;
        background: #fff;
        padding: 8mm 8mm 8mm 20mm;
        box-shadow: 0 4px 18px rgba(0,0,0,0.22);
      }
    }

    .att-masthead {
      text-align: center;
      border-bottom: 2pt double #000;
      padding-bottom: 4px;
      margin-bottom: 5px;
    }
    .att-masthead .org-title {
      font-size: ${isLegal ? '10.8pt' : '9.8pt'};
      font-weight: bold;
      letter-spacing: 0.3px;
      color: #000;
    }
    .att-masthead .doc-title {
      font-size: ${isLegal ? '13.5pt' : '12.2pt'};
      font-weight: bold;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      margin: 1px 0;
      text-decoration: underline;
      text-underline-offset: 2.5px;
    }
    .att-masthead .course-sub {
      font-size: ${isLegal ? '8.5pt' : '7.8pt'};
      font-weight: bold;
      color: #222;
    }

    .att-spec-strip {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 5px;
      font-family: 'Times New Roman', Times, serif;
      font-size: ${isLegal ? '8pt' : '7.3pt'};
    }
    .att-spec-strip td {
      border: 0.75pt solid #000;
      padding: 2.5px 6px;
      background: #fafafa;
    }

    .att-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-family: 'Times New Roman', Times, serif;
    }
    .att-table th, .att-table td {
      border: 0.65pt solid #111;
      padding: ${isLegal ? '2px 2px' : '1.5px 1px'};
      vertical-align: middle;
      text-align: center;
      overflow: hidden;
    }
    .att-table thead th {
      background: #eaecef;
      color: #000;
      font-weight: bold;
      font-size: ${isLegal ? '7.2pt' : '6.3pt'};
      line-height: 1.1;
    }
    .col-idx { width: ${isLegal ? '6mm' : '5mm'}; font-weight: bold; }
    .col-name {
      width: ${isLegal ? '52mm' : '42mm'};
      text-align: left !important;
      padding-left: 3px !important;
      font-family: 'Calibri', 'Arial', sans-serif;
      font-weight: bold;
      font-size: ${isLegal ? '7.3pt' : '6.4pt'};
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .col-reg {
      width: ${isLegal ? '21mm' : '17.5mm'};
      font-size: ${isLegal ? '6.6pt' : '5.8pt'};
      white-space: nowrap;
    }
    .col-sum {
      width: ${isLegal ? '6.5mm' : '5.5mm'};
      font-weight: bold;
      background: #f5f6f8;
      font-size: ${isLegal ? '6.8pt' : '6pt'};
    }
    .col-pct {
      width: ${isLegal ? '9mm' : '7.8mm'};
      font-weight: bold;
      background: #eaecef;
      font-size: ${isLegal ? '6.8pt' : '6pt'};
    }
    .day-hdr-wknd {
      background: #d5d9e0 !important;
      color: #333 !important;
    }
    .day-hdr-hol {
      background: #dfe3e8 !important;
      color: #000 !important;
    }
    .cell-wknd {
      background: #f0f2f5;
      color: #777;
      font-size: 5.5pt;
    }
    .cell-hol {
      background: #e9ecef;
      color: #333;
      font-weight: bold;
      font-size: 5.5pt;
    }
    .st-P {
      font-weight: bold;
      color: #000;
      font-size: ${isLegal ? '7pt' : '6.2pt'};
    }
    .st-A {
      font-weight: bold;
      color: #000;
      background: #f3f4f6;
      text-decoration: underline;
      font-size: ${isLegal ? '7pt' : '6.2pt'};
    }
    .st-L, .st-E {
      font-weight: bold;
      font-style: italic;
      color: #111;
      font-size: ${isLegal ? '6.8pt' : '6pt'};
    }
    .tot-row td {
      background: #eaecef;
      font-weight: bold;
      font-size: ${isLegal ? '6.6pt' : '5.8pt'};
      border-top: 1.2pt solid #000;
      border-bottom: 1.2pt solid #000;
    }

    .att-footer {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-top: 6px;
      padding-top: 4px;
      font-family: 'Book Antiqua', 'Times New Roman', serif;
      font-size: ${isLegal ? '7.8pt' : '7pt'};
    }
    .sig-row {
      display: flex;
      gap: 28mm;
    }
    .sig-block {
      min-width: 52mm;
    }
    .sig-line {
      border-bottom: 0.75pt dotted #000;
      height: 14px;
      margin-bottom: 2px;
    }
  </style>
</head>
<body>
  <div class="no-print no-print-bar">
    <div>
      <strong>${esc(titleLabel)} — ${esc(batch.name)}</strong>
      <span style="margin-left:10px;background:#1e293b;padding:3px 8px;border-radius:4px;font-size:11px;color:#cbd5e1;">
        ${isLegal ? 'Legal Landscape (355.6 × 215.9mm) · 20mm Left Gutter' : 'A4 Landscape (297 × 210mm) · 20mm Left Gutter'}
      </span>
    </div>
    <div style="display:flex;align-items:center;">
      ${a4Href && a4Href !== '#' ? `<a href="${a4Href}" class="btn ${!isLegal ? '' : 'btn-secondary'}" style="${!isLegal ? 'background:#059669;' : ''}">A4 Landscape</a>` : ''}
      ${legalHref && legalHref !== '#' ? `<a href="${legalHref}" class="btn ${isLegal ? '' : 'btn-secondary'}" style="${isLegal ? 'background:#059669;' : ''}">Legal Landscape</a>` : ''}
      <button class="btn btn-secondary" onclick="window.print()">🖨️ Print</button>
      <a href="${pdfHref}" class="btn">⬇️ Download PDF</a>
    </div>
  </div>

  ${monthsData.map(mData => {
    const {
      monthKey,
      year,
      mon,
      daysInMonth,
      students = [],
      records = {},
      holidayMap = {},
      markedDaysCount = 0
    } = mData;
    const mIdx = Math.max(0, Math.min(11, Number(mon) - 1));
    const monthNameEn = MONTH_NAMES_EN[mIdx];
    const monthNameSi = MONTH_NAMES_SI[mIdx];

    const daysArr = Array.from({ length: daysInMonth }, (_, i) => {
      const d = i + 1;
      const dateStr = `${year}-${String(mon).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dow = new Date(year, mon - 1, d).getDay();
      const isWeekend = dow === 0 || dow === 6;
      const holidayName = holidayMap[dateStr] || null;
      return { d, dateStr, dow, dowShort: DOW_SHORT[dow], isWeekend, holidayName };
    });

    // Daily present count
    const dailyPresent = {};
    daysArr.forEach(({ d }) => { dailyPresent[d] = 0; });

    let totalPresentAll = 0;
    let totalMarkedCellsAll = 0;

    const studentRows = students.map((stu, idx) => {
      const stuRec = records[stu.id] || {};
      let p = 0, a = 0, l = 0, e = 0;
      daysArr.forEach(({ d }) => {
        const st = stuRec[d];
        if (st === 'P') { p++; dailyPresent[d] = (dailyPresent[d] || 0) + 1; }
        else if (st === 'A') a++;
        else if (st === 'L') { l++; dailyPresent[d] = (dailyPresent[d] || 0) + 1; }
        else if (st === 'E') e++;
      });
      const totalMarked = p + a + l + e;
      totalPresentAll += (p + l);
      totalMarkedCellsAll += totalMarked;
      const pct = totalMarked > 0 ? Math.round(((p + l) / totalMarked) * 100) : null;
      return { stu, idx: idx + 1, stuRec, p, a, l, e, pct };
    });

    const overallRate = totalMarkedCellsAll > 0 ? Math.round((totalPresentAll / totalMarkedCellsAll) * 100) : 0;
    const holidayEntries = Object.entries(holidayMap || {});

    return `
      <section class="att-sheet">
        <div class="att-masthead">
          <div class="org-title">ජාතික තරුණ සේවා සභාව — NATIONAL YOUTH SERVICES COUNCIL · ${esc(centreSi)} (${esc(centreEn)})</div>
          <div class="doc-title">ශිෂ්‍ය මාසික පැමිණීමේ ලේඛනය — STUDENT MONTHLY ATTENDANCE REGISTER</div>
          <div class="course-sub">${esc(courseName)} · National Competency Standard (NCS: ${esc(batch.ncs_code || 'K72S002')})</div>
        </div>

        <table class="att-spec-strip">
          <tr>
            <td><strong>Batch / Intake :-</strong> ${esc(batch.name)}</td>
            <td><strong>Month &amp; Year :-</strong> ${esc(monthNameEn)} ${year} (${esc(monthNameSi)})</td>
            <td><strong>Total Trainees :-</strong> ${students.length}</td>
            <td><strong>Marked Training Days :-</strong> ${markedDaysCount} Days</td>
            <td><strong>Monthly Attendance Rate :-</strong> ${markedDaysCount > 0 ? `${overallRate}%` : 'Not Marked'}</td>
            <td><strong>Instructor :-</strong> ${esc(teacherName)}</td>
          </tr>
        </table>

        <table class="att-table">
          <thead>
            <tr>
              <th rowspan="2" class="col-idx">#</th>
              <th rowspan="2" class="col-name">Trainee Name</th>
              <th rowspan="2" class="col-reg">Reg. No.</th>
              ${daysArr.map(day => `
                <th class="${day.isWeekend ? 'day-hdr-wknd' : day.holidayName ? 'day-hdr-hol' : ''}" title="${day.holidayName ? esc(day.holidayName) : day.dateStr}">
                  ${day.d}
                </th>
              `).join('')}
              <th rowspan="2" class="col-sum" title="Present">P</th>
              <th rowspan="2" class="col-sum" title="Absent">A</th>
              <th rowspan="2" class="col-sum" title="Late">L</th>
              <th rowspan="2" class="col-sum" title="Excused">E</th>
              <th rowspan="2" class="col-pct">%</th>
            </tr>
            <tr>
              ${daysArr.map(day => `
                <th class="${day.isWeekend ? 'day-hdr-wknd' : day.holidayName ? 'day-hdr-hol' : ''}" style="font-size:${isLegal ? '5.6pt' : '5pt'};font-weight:normal;">
                  ${day.holidayName ? 'H' : day.dowShort}
                </th>
              `).join('')}
            </tr>
          </thead>
          <tbody>
            ${studentRows.map(({ stu, idx, stuRec, p, a, l, e, pct }) => `
              <tr>
                <td class="col-idx">${idx}</td>
                <td class="col-name">${esc(stu.full_name)}</td>
                <td class="col-reg">${esc(stu.reg_no || stu.student_code || '')}</td>
                ${daysArr.map(day => {
                  const st = stuRec[day.d];
                  if (st) {
                    return `<td class="st-${esc(st)}">${esc(st)}</td>`;
                  }
                  if (day.holidayName) {
                    return `<td class="cell-hol" title="${esc(day.holidayName)}">H</td>`;
                  }
                  if (day.isWeekend) {
                    return `<td class="cell-wknd">-</td>`;
                  }
                  return `<td></td>`;
                }).join('')}
                <td class="col-sum">${p || 0}</td>
                <td class="col-sum">${a || 0}</td>
                <td class="col-sum">${l || 0}</td>
                <td class="col-sum">${e || 0}</td>
                <td class="col-pct">${pct !== null ? `${pct}%` : '-'}</td>
              </tr>
            `).join('')}
            <tr class="tot-row">
              <td colspan="3" style="text-align:right;padding-right:6px;">DAILY PRESENT COUNT :-</td>
              ${daysArr.map(day => {
                const cnt = dailyPresent[day.d] || 0;
                return `<td class="${day.isWeekend ? 'day-hdr-wknd' : day.holidayName ? 'day-hdr-hol' : ''}">${cnt > 0 ? cnt : (day.holidayName ? 'H' : '-')}</td>`;
              }).join('')}
              <td colspan="4" style="text-align:right;padding-right:4px;">AVG :-</td>
              <td>${markedDaysCount > 0 ? `${overallRate}%` : '-'}</td>
            </tr>
          </tbody>
        </table>

        <div class="att-footer">
          <div>
            <div style="font-weight:bold;">
              Legend :- &nbsp; <strong>P</strong> = Present &nbsp;|&nbsp; <strong>A</strong> = Absent &nbsp;|&nbsp; <strong>L</strong> = Late &nbsp;|&nbsp; <strong>E</strong> = Excused &nbsp;|&nbsp; <strong>H</strong> = Public Holiday &nbsp;|&nbsp; <strong>Sa/Su</strong> = Weekend
            </div>
            ${holidayEntries.length > 0 ? `
              <div style="margin-top:2px;color:#333;font-size:6.5pt;font-style:italic;">
                Public Holidays in ${esc(monthNameEn)} ${year}: ${holidayEntries.map(([dt, nm]) => `${Number(dt.slice(8, 10))} ${monthNameEn.slice(0, 3)} (${esc(nm)})`).join(' · ')}
              </div>
            ` : `
              <div style="margin-top:2px;color:#333;font-size:6.5pt;font-style:italic;">
                Official Student Attendance Register · Technical Training Centre – Akuressa (${esc( monthKey )})
              </div>
            `}
          </div>

          <div class="sig-row">
            <div class="sig-block">
              <div class="sig-line"></div>
              <div><strong>Prepared by :-</strong> ${esc(teacherName)}</div>
              <div style="font-size:6.6pt;color:#333;">${esc(teacherDesig)}</div>
            </div>
            <div class="sig-block">
              <div class="sig-line"></div>
              <div><strong>Approved by :-</strong> ${esc(approverName)}</div>
              <div style="font-size:6.6pt;color:#333;">${esc(approverTitle)}</div>
            </div>
          </div>
        </div>
      </section>
    `;
  }).join('')}
</body>
</html>`;
}

// =====================================================================
// TVEC ACCREDITATION FORMAT T-1 (SCHEME OF TRAINING) & T-2 (PRESENTATION)
// Reusable Technical Subject Format (M01 - M12, excluding Basic Modules)
// Uses relative Month & Week numbers (no fixed calendar dates)
// =====================================================================
function renderTvecT1T2({
  modules = [],
  meta = {},
  part = 'both', // 'both' | 't1' | 't2'
  timeUnit = 'hours', // 'hours' | 'minutes'
  pdfHref = '#',
  xlsxHref = null,
  unitToggleHref = null,
  titleLabel = 'TVEC Format T-1 & T-2 — Scheme of Training & Presentation'
}) {
  const useHours = String(timeUnit).toLowerCase() !== 'minutes';
  const fmtHrsCell = (h) => {
    const n = Number(h);
    if (Number.isInteger(n)) return `${String(n).padStart(2, '0')} ${n === 1 ? 'Hr' : 'Hrs'}`;
    const clean = Number(n.toFixed(2));
    return `${clean} ${clean === 1 ? 'Hr' : 'Hrs'}`;
  };
  const institution = meta.institution || 'VTC - Akuressa (NYSC)';
  const trade = meta.trade || 'ICT Technician';
  const instructor = meta.instructor || 'K.A.R.Lakshan';
  const traineesCount = meta.traineesCount || 25;

  const showT1 = part === 'both' || part === 't1';
  const showT2 = part === 'both' || part === 't2';

  // Helper to compute rowspan for contiguous identical values in T-1 (Month & Week No)
  function computeContiguousSpans(tasks, keyFn) {
    const spans = new Array(tasks.length).fill(0);
    let i = 0;
    while (i < tasks.length) {
      let j = i;
      const val = keyFn(tasks[i]);
      while (j + 1 < tasks.length && keyFn(tasks[j + 1]) === val) j++;
      spans[i] = j - i + 1;
      i = j + 1;
    }
    return spans;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${esc(titleLabel)}</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 8mm 10mm 8mm 20mm;
    }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      margin: 0;
      padding: 0;
      color: #000;
      font-family: 'Calibri', 'Arial', 'Times New Roman', sans-serif;
      font-size: 9.5pt;
    }
    ${TOOLBAR_CSS}
    .tvec-page {
      width: 100%;
      page-break-after: always;
      break-after: page;
    }
    .tvec-page:last-of-type {
      page-break-after: auto;
      break-after: auto;
    }
    @media screen {
      body { background: #e2e8f0; }
      .tvec-page {
        width: 297mm;
        min-height: 210mm;
        margin: 14px auto;
        background: #fff;
        padding: 10mm 12mm 10mm 20mm;
        box-shadow: 0 4px 18px rgba(0,0,0,0.22);
      }
    }
    @media print {
      body { background: #fff; }
      .no-print { display: none !important; }
      tr { break-inside: avoid; }
    }

    /* T-1 Top Header Layout matching exact TVEC Excel sheet */
    .t1-top-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 10px;
    }
    .t1-main-title {
      font-size: 14pt;
      font-weight: bold;
      text-align: center;
      flex: 1;
    }
    .t1-format-box {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 10.5pt;
      font-weight: bold;
    }
    .t1-format-badge {
      border: 1pt solid #000;
      padding: 2px 12px;
      font-weight: bold;
      background: #fff;
    }

    .t1-meta-grid {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 8px;
    }
    .t1-meta-grid td {
      padding: 3px 6px;
      font-size: 9.5pt;
    }
    .t1-box-val {
      border: 1pt solid #000;
      font-weight: bold;
      text-align: center;
      background: #fff;
      height: 22px;
    }
    .t1-box-lbl {
      font-weight: bold;
      text-align: center;
      padding-top: 2px;
      font-size: 9pt;
    }

    /* T-1 Main Table */
    .t1-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 6px;
    }
    .t1-table th, .t1-table td {
      border: 1pt solid #000;
      padding: 5px 6px;
      font-size: 9.5pt;
      vertical-align: middle;
    }
    .t1-table thead th {
      font-weight: bold;
      text-align: center;
      background: #f8fafc;
      height: 36px;
    }
    .t1-c { text-align: center; }
    .t1-side-cell {
      vertical-align: middle !important;
      font-size: 9pt;
      line-height: 1.5;
      white-space: pre-line;
    }

    /* T-2 Presentation Block */
    .t2-header-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 3px;
    }
    .t2-pres-label {
      font-size: 11pt;
      font-weight: bold;
    }
    .t2-format-tag {
      font-size: 9.5pt;
      font-weight: bold;
      border: 1pt solid #000;
      padding: 1px 8px;
    }
    .t2-task-banner {
      font-size: 10.5pt;
      font-weight: bold;
      padding: 3px 0 4px 0;
      border-bottom: 1.5pt solid #000;
      margin-bottom: 4px;
    }
    .t2-eval-note {
      font-size: 8.8pt;
      font-style: italic;
      margin-bottom: 6px;
      color: #111;
    }
    .t2-table {
      width: 100%;
      border-collapse: collapse;
    }
    .t2-table th, .t2-table td {
      border: 1pt solid #000;
      padding: 4px 6px;
      font-size: 9pt;
      vertical-align: middle;
    }
    .t2-table thead th {
      font-weight: bold;
      text-align: center;
      background: #f8fafc;
      height: 34px;
    }
    .t2-step-hdr {
      font-weight: bold;
      background: #fafafa;
    }
    .t2-total-row td {
      border: none;
      padding-top: 4px;
      font-weight: bold;
      text-align: center;
      font-size: 9.5pt;
    }
  </style>
</head>
<body>
  <div class="print-toolbar no-print">
    <div class="toolbar-title">${esc(titleLabel)}</div>
    <div class="toolbar-actions">
      ${unitToggleHref ? `<a class="btn" style="background:#334155;color:#fff;text-decoration:none;" href="${unitToggleHref}">⏱ Switch to ${useHours ? 'Minutes (mns)' : 'Hours (Hrs)'}</a>` : ''}
      ${xlsxHref ? `<a class="btn btn-pdf" style="background:#15803d;" href="${xlsxHref}">📥 Download Excel (.xlsx)</a>` : ''}
      <a class="btn btn-pdf" href="${pdfHref}">⬇ Save as PDF</a>
      <button class="btn btn-print" onclick="window.print()">🖨 Print Document</button>
    </div>
  </div>

  ${modules.map(mod => {
    const tasks = mod.tasks || [];
    const monthSpans = computeContiguousSpans(tasks, t => t.month);
    const weekSpans = computeContiguousSpans(tasks, t => String(t.week));
    const resLines = (mod.resources || []).join('\n');
    const srvLines = (mod.services || []).join('\n');
    const assLines = (mod.assessment || []).join('\n');
    const mediaLines = (mod.media || ['White Board.', 'MM Projector.', 'Computers.', 'PG & Skill Standard.']).join('\n');

    const t1Section = showT1 ? `
      <section class="tvec-page">
        <div class="t1-top-bar">
          <div style="width:120px;"></div>
          <div class="t1-main-title">Scheme of Training</div>
          <div class="t1-format-box">
            <span>Format</span>
            <span class="t1-format-badge">T - 1</span>
          </div>
        </div>

        <table class="t1-meta-grid">
          <tr>
            <td style="width:24%;" class="t1-box-val">${esc(institution)}</td>
            <td style="width:4%;"></td>
            <td style="width:28%;" class="t1-box-val">${esc(trade)}</td>
            <td style="width:10%;"></td>
            <td style="width:18%;" class="t1-box-val">${esc(instructor)}</td>
            <td style="width:3%;"></td>
            <td style="width:13%;" class="t1-box-val">${esc(traineesCount)}</td>
          </tr>
          <tr>
            <td class="t1-box-lbl">Institution</td>
            <td></td>
            <td class="t1-box-lbl">Trade</td>
            <td></td>
            <td class="t1-box-lbl">Instructor</td>
            <td></td>
            <td class="t1-box-lbl">No.of Trainees</td>
          </tr>
          <tr style="height:8px;"><td colspan="7"></td></tr>
          <tr>
            <td colspan="3" class="t1-box-val" style="text-align:left;padding-left:10px;">
              ${esc(mod.headerTitle || `${mod.code} - ${mod.title}`)} (${mod.totalHours} Hrs)
            </td>
            <td></td>
            <td class="t1-box-val">&nbsp;</td>
            <td></td>
            <td class="t1-box-val">&nbsp;</td>
          </tr>
          <tr>
            <td colspan="3" class="t1-box-lbl">Module</td>
            <td></td>
            <td class="t1-box-lbl">Date of Prepared</td>
            <td></td>
            <td class="t1-box-lbl">Date of Revised</td>
          </tr>
        </table>

        <table class="t1-table">
          <thead>
            <tr>
              <th style="width:7%;">Month</th>
              <th style="width:9%;">Week No</th>
              <th style="width:9%;">${useHours ? 'Hours' : 'Session'}</th>
              <th colspan="2" style="width:33%;">Module &amp; Coverd<br><span style="font-weight:normal;font-size:8.5pt;">expected cover</span></th>
              <th style="width:15%;">Resource &amp; Cost</th>
              <th style="width:13%;">Service &amp; Utility</th>
              <th style="width:14%;">Assesment Guidance</th>
            </tr>
          </thead>
          <tbody>
            ${tasks.map((t, idx) => `
              <tr>
                ${monthSpans[idx] > 0 ? `<td rowspan="${monthSpans[idx]}" class="t1-c"><strong>${t.month}</strong></td>` : ''}
                ${weekSpans[idx] > 0 ? `<td rowspan="${weekSpans[idx]}" class="t1-c"><strong>${esc(t.week)}</strong></td>` : ''}
                <td class="t1-c"><strong>${useHours ? esc(t.hoursFormatted || fmtHrsCell((t.minutes || t.sessions * 180) / 60)) : t.sessions}</strong></td>
                <td class="t1-c" style="width:6%;font-weight:bold;">${esc(t.code)}</td>
                <td style="width:27%;">${esc(t.title)}</td>
                ${idx === 0 ? `
                  <td rowspan="${tasks.length}" class="t1-side-cell">${esc(resLines)}</td>
                  <td rowspan="${tasks.length}" class="t1-side-cell">${esc(srvLines)}</td>
                  <td rowspan="${tasks.length}" class="t1-side-cell">${esc(assLines)}</td>
                ` : ''}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </section>
    ` : '';

    const t2Sections = showT2 ? tasks.map(t => {
      const ts = t.timeSplit || { intro: 10, theory: 15, demo: 25, guided: 40, individual: 50, evaluation: 35, feedback: 5, total: t.minutes || 180 };
      const hs = t.hourSplit || { intro: 0.25, theory: 0.5, demo: 0.5, guided: 0.5, individual: 0.75, evaluation: 0.25, feedback: 0.25, total: 3 };
      const fmtStep = (key) => useHours ? fmtHrsCell(hs[key]) : `${String(ts[key]).padStart(2, '0')} mns`;
      const fmtTotal = useHours ? fmtHrsCell(hs.total) : `${ts.total} mns`;
      const theoryList = (t.theory && t.theory.length) ? t.theory : [`Core concepts and practical steps for ${t.title}.`];
      const totalBodyRows = 4 + (1 + theoryList.length) + 5;

      return `
        <section class="tvec-page">
          <div class="t2-header-row">
            <div class="t2-pres-label">B . Presentation</div>
            <div class="t2-format-tag">Format : T - 2 (${esc(mod.code)})</div>
          </div>
          <div class="t2-task-banner">
            ${esc(t.code)} - ${esc(t.title)} (${esc(fmtTotal)})
          </div>
          <div class="t2-eval-note">
            Activities related to evaluations should also be included here
          </div>

          <table class="t2-table">
            <thead>
              <tr>
                <th style="width:7%;">Serial No</th>
                <th colspan="2" style="width:36%;">Teaching process<br>Teacher(Trainer) activities</th>
                <th style="width:20%;">Lerning process<br>Student(Trainee) activities</th>
                <th style="width:12%;">Methodology</th>
                <th style="width:15%;">Reqired Media</th>
                <th style="width:10%;">${useHours ? 'Time (Hrs)' : 'Time'}</th>
              </tr>
            </thead>
            <tbody>
              <!-- Step 1: Introduction (4 rows) -->
              <tr>
                <td rowspan="4" class="t1-c"><strong>1</strong></td>
                <td colspan="2" class="t2-step-hdr">Introduction</td>
                <td rowspan="4" class="t1-c">Actively Participating</td>
                <td rowspan="4" class="t1-c">Discussion</td>
                <td rowspan="${totalBodyRows}" class="t1-side-cell" style="padding:8px;">${esc(mediaLines)}</td>
                <td rowspan="4" class="t1-c"><strong>${esc(fmtStep('intro'))}</strong></td>
              </tr>
              <tr>
                <td class="t1-c" style="width:4%;">1</td>
                <td>Entrance</td>
              </tr>
              <tr>
                <td class="t1-c">2</td>
                <td>Explain the title</td>
              </tr>
              <tr>
                <td class="t1-c">3</td>
                <td>Explain the target of title</td>
              </tr>

              <!-- Step 2: Theory (1 + theoryList.length rows) -->
              <tr>
                <td rowspan="${1 + theoryList.length}" class="t1-c"><strong>2</strong></td>
                <td colspan="2" class="t2-step-hdr">Theory</td>
                <td rowspan="${1 + theoryList.length}" class="t1-c">Notedown theory knowlage</td>
                <td rowspan="${1 + theoryList.length}" class="t1-c">Lecture</td>
                <td rowspan="${1 + theoryList.length}" class="t1-c"><strong>${esc(fmtStep('theory'))}</strong></td>
              </tr>
              ${theoryList.map((th, thIdx) => `
                <tr>
                  <td class="t1-c">${thIdx + 1}</td>
                  <td>${esc(th)}</td>
                </tr>
              `).join('')}

              <!-- Step 3: Demonstration -->
              <tr>
                <td class="t1-c"><strong>3</strong></td>
                <td colspan="2" class="t2-step-hdr">Demonstration</td>
                <td class="t1-c">Looking</td>
                <td class="t1-c">Group</td>
                <td class="t1-c"><strong>${esc(fmtStep('demo'))}</strong></td>
              </tr>

              <!-- Step 4: Train under guidance -->
              <tr>
                <td class="t1-c"><strong>4</strong></td>
                <td colspan="2" class="t2-step-hdr">Train under guidance</td>
                <td class="t1-c">Training under guidance</td>
                <td class="t1-c">Group</td>
                <td class="t1-c"><strong>${esc(fmtStep('guided'))}</strong></td>
              </tr>

              <!-- Step 5: Train under Individual -->
              <tr>
                <td class="t1-c"><strong>5</strong></td>
                <td colspan="2" class="t2-step-hdr">Train under Induvidual</td>
                <td class="t1-c">Self Training</td>
                <td class="t1-c">Induvidual</td>
                <td class="t1-c"><strong>${esc(fmtStep('individual'))}</strong></td>
              </tr>

              <!-- Step 6: Performance checking -->
              <tr>
                <td class="t1-c"><strong>6</strong></td>
                <td colspan="2" class="t2-step-hdr">Performance checking</td>
                <td class="t1-c">face to performance test</td>
                <td class="t1-c">Evaluation</td>
                <td class="t1-c"><strong>${esc(fmtStep('evaluation'))}</strong></td>
              </tr>

              <!-- Step 7: Feedback -->
              <tr>
                <td class="t1-c"><strong>7</strong></td>
                <td colspan="2" class="t2-step-hdr">Feedback</td>
                <td class="t1-c">Actively Participating</td>
                <td class="t1-c">Discussion</td>
                <td class="t1-c"><strong>${esc(fmtStep('feedback'))}</strong></td>
              </tr>

              <tr class="t2-total-row">
                <td colspan="6" style="text-align:right;padding-right:8px;">Total Duration :-</td>
                <td style="border:1pt solid #000;background:#f8fafc;">${esc(fmtTotal)}</td>
              </tr>
            </tbody>
          </table>
        </section>
      `;
    }).join('') : '';

    return t1Section + t2Sections;
  }).join('')}
</body>
</html>`;
}

module.exports = {
  renderMonthlyReport,
  renderChecklist,
  renderBatchChecklists,
  renderLessonPlan,
  renderMonthlyCalendarPlan,
  renderBatchMonthlyCalendarPlan,
  renderMonthlyAttendance,
  renderWorkPlan,
  renderTvecT1T2,
  paginateStudents,
  splitName,
  SI_MONTHS
};


