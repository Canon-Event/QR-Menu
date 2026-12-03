"""Create an editable, styled Word handover from docs/technical-kt.md.

Uses only Python's standard library. Optional Word rendering is a separate step.
"""

from __future__ import annotations

import re
import textwrap
import zipfile
from html import escape
from pathlib import Path
from xml.etree import ElementTree as ET


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'docs' / 'technical-kt.md'
OUTPUT = ROOT / 'docs' / 'technical-kt.docx'
W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
REL = 'http://schemas.openxmlformats.org/package/2006/relationships'
ET.register_namespace('w', W)
ET.register_namespace('r', R)

NAVY = '142C40'
TEAL = '087E82'
INK = '26384A'
MUTED = '607386'
PALE = 'F0F5F8'
LINE = 'DCE5EC'
WHITE = 'FFFFFF'
WIDTH = 9890


def el(tag, parent=None, text=None, **attrs):
    node = ET.Element(f'{{{W}}}{tag}')
    for key, value in attrs.items():
        node.set(f'{{{W}}}{key}', str(value))
    if text is not None:
        node.text = text
    if parent is not None:
        parent.append(node)
    return node


def xml(node):
    return ET.tostring(node, encoding='utf-8', xml_declaration=True)


def normalize_properties(root):
    """Keep OOXML property elements in their schema-defined order."""
    orders = {
        'pPr': 'pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange',
        'rPr': 'rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange',
        'tblPr': 'tblStyle tblpPr tblOverlap bidiVisual tblStyleRowBandSize tblStyleColBandSize tblW jc tblCellSpacing tblInd tblBorders shd tblLayout tblCellMar tblLook tblCaption tblDescription tblPrChange',
        'tcPr': 'cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText vAlign hideMark headers cellIns cellDel cellMerge tcPrChange',
        'sectPr': 'headerReference footerReference footnotePr endnotePr type pgSz pgMar paperSrc pgBorders lnNumType pgNumType cols formProt vAlign noEndnote titlePg textDirection bidi rtlGutter docGrid printerSettings sectPrChange',
    }
    for name, sequence in orders.items():
        ranks = {tag: i for i, tag in enumerate(sequence.split())}
        for node in root.iter(f'{{{W}}}{name}'):
            node[:] = sorted(node, key=lambda n: ranks.get(n.tag.rsplit('}', 1)[-1], 999))
    return root


def run(parent, text, bold=False, font=None, color=None, size=None):
    node = el('r', parent)
    properties = el('rPr', node)
    if bold:
        el('b', properties)
    if font:
        el('rFonts', properties, ascii=font, hAnsi=font, eastAsia=font, cs=font)
    if color:
        el('color', properties, val=color)
    if size:
        el('sz', properties, val=round(size * 2))
    for index, part in enumerate(text.split('\n')):
        if index:
            el('br', node)
        t = el('t', node, text=part)
        t.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
    return node


def inline(parent, text, size=None, color=None, bold=False):
    pattern = r'(`[^`]+`|\*\*.+?\*\*|\[[^\]]+\]\([^)]+\))'
    for part in re.split(pattern, text):
        if not part:
            continue
        if part.startswith('`') and part.endswith('`'):
            run(parent, part[1:-1], font='Consolas', color=color or TEAL,
                size=(size - 0.5) if size else 9.5, bold=bold)
        elif part.startswith('**') and part.endswith('**'):
            run(parent, part[2:-2], bold=True, color=color, size=size)
        elif part.startswith('[') and re.match(r'\[[^\]]+\]\([^)]+\)', part):
            label = re.match(r'\[([^\]]+)\]', part).group(1)
            run(parent, label, bold=True, color=color or TEAL, size=size)
        else:
            run(parent, part, bold=bold, color=color, size=size)


def paragraph(parent, text='', style=None, before=None, after=None,
              keep=False, align=None, size=None, color=None, bold=False):
    p = el('p', parent)
    props = el('pPr', p)
    if style:
        el('pStyle', props, val=style)
    if keep:
        el('keepNext', props)
    el('widowControl', props)
    if before is not None or after is not None:
        attrs = {}
        if before is not None:
            attrs['before'] = before
        if after is not None:
            attrs['after'] = after
        el('spacing', props, **attrs)
    if align:
        el('jc', props, val=align)
    inline(p, text, size=size, color=color, bold=bold)
    return p


def cell(parent, width, fill=None):
    td = el('tc', parent)
    props = el('tcPr', td)
    el('tcW', props, w=width, type='dxa')
    if fill:
        el('shd', props, fill=fill, val='clear')
    margins = el('tcMar', props)
    for edge, value in [('top', 100), ('left', 140), ('bottom', 100), ('right', 140)]:
        el(edge, margins, w=value, type='dxa')
    el('vAlign', props, val='top')
    return td


def table(parent, widths):
    tbl = el('tbl', parent)
    props = el('tblPr', tbl)
    el('tblW', props, w=sum(widths), type='dxa')
    el('tblLayout', props, type='fixed')
    borders = el('tblBorders', props)
    for edge in ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']:
        el(edge, borders, val='single', sz=4, color=LINE)
    grid = el('tblGrid', tbl)
    for width in widths:
        el('gridCol', grid, w=width)
    return tbl


def row(parent, header=False):
    tr = el('tr', parent)
    props = el('trPr', tr)
    el('cantSplit', props)
    if header:
        el('tblHeader', props)
    return tr


def render_table(parent, rows):
    columns = len(rows[0])
    # File maps receive enough width to keep paths readable at normal zoom.
    if columns == 3:
        ratios = [0.22, 0.35, 0.43]
        if 'Module' in rows[0][0] or 'Start here' in rows[0][0]:
            ratios = [0.20, 0.43, 0.37]
    else:
        ratios = [0.43, 0.57]
    widths = [round(WIDTH * r) for r in ratios]
    widths[-1] = WIDTH - sum(widths[:-1])
    tbl = table(parent, widths)
    for index, values in enumerate(rows):
        tr = row(tbl, header=index == 0)
        for value, width in zip(values, widths):
            td = cell(tr, width, NAVY if index == 0 else ('F4F7FA' if index % 2 == 0 else WHITE))
            paragraph(td, value, style='TableText', after=15,
                      color=WHITE if index == 0 else INK,
                      bold=index == 0, size=9)
    paragraph(parent, '', after=60, size=2)


def priority_card(parent, values, index):
    priority, evidence, acceptance = values
    level = re.search(r'P[012]', priority).group(0)
    colors = {'P0': ('A02B27', 'FCEEEE'), 'P1': ('81540C', 'FFF6E5'), 'P2': ('1E627C', 'EDF5F9')}
    accent, fill = colors[level]
    title_match = re.match(r'\*\*(.+?)\*\*\s*(.*)', evidence)
    title, explanation = title_match.groups() if title_match else (evidence, '')
    title = title.rstrip('.')
    p = paragraph(parent, f'{index:02d}  {title}', style='Heading3', keep=True,
                  before=190, after=60, color=accent)
    tbl = table(parent, [WIDTH])
    tr = row(tbl)
    td = cell(tr, WIDTH, fill)
    paragraph(td, priority.replace('**', ''), style='Small', keep=True,
              after=55, color=accent, bold=True, size=9)
    paragraph(td, f'**EVIDENCE**  {explanation}', style='CardText', keep=True, after=80)
    paragraph(td, f'**ACCEPTANCE CRITERIA**  {acceptance}', style='CardText', after=20)
    paragraph(parent, '', after=30, size=2)


def code_block(parent, lines, language):
    tbl = table(parent, [WIDTH])
    td = cell(row(tbl), WIDTH, 'EDF3F6')
    paragraph(td, 'COMMANDS' if language == 'powershell' else 'REQUEST / DATA FLOW',
              style='Small', keep=True, after=70, color=MUTED, bold=True, size=8)
    for line in lines:
        # No raster assets: every diagram and command remains selectable.
        wrapped = textwrap.wrap(line, width=100, replace_whitespace=False,
                                drop_whitespace=False, break_long_words=False,
                                break_on_hyphens=False) or ['']
        for part in wrapped:
            p = el('p', td)
            props = el('pPr', p)
            el('pStyle', props, val='Code')
            run(p, part, font='Consolas', color=NAVY, size=8.5)
    paragraph(parent, '', after=50, size=2)


def styles_xml():
    root = el('styles')
    defaults = el('docDefaults', root)
    rp = el('rPr', el('rPrDefault', defaults))
    el('rFonts', rp, ascii='Calibri', hAnsi='Calibri', eastAsia='Calibri', cs='Calibri')
    el('sz', rp, val=21)
    el('color', rp, val=INK)
    el('lang', rp, val='en-IN')
    pp = el('pPr', el('pPrDefault', defaults))
    el('spacing', pp, after=100, line=272, lineRule='auto')
    el('widowControl', pp)

    definitions = [
        ('Normal', 'Normal', 10.5, INK, False, None),
        ('Title', 'Title', 40, NAVY, True, None),
        ('Subtitle', 'Subtitle', 16, MUTED, False, None),
        ('Heading1', 'heading 1', 25, NAVY, True, 0),
        ('Heading2', 'heading 2', 15, TEAL, True, 1),
        ('Heading3', 'heading 3', 11.5, NAVY, True, 2),
        ('TableText', 'Table text', 9, INK, False, None),
        ('CardText', 'Priority details', 10, INK, False, None),
        ('Small', 'Small text', 9, MUTED, False, None),
        ('Code', 'Code block', 8.5, NAVY, False, None),
        ('ListText', 'List text', 10.5, INK, False, None),
    ]
    for name, label, size, color, bold, outline in definitions:
        st = el('style', root, type='paragraph', styleId=name)
        if name == 'Normal':
            st.set(f'{{{W}}}default', '1')
        el('name', st, val=label)
        if name != 'Normal':
            el('basedOn', st, val='Normal')
        el('next', st, val='Normal')
        el('qFormat', st)
        ppr = el('pPr', st)
        if outline is not None:
            el('outlineLvl', ppr, val=outline)
            el('keepNext', ppr)
            el('keepLines', ppr)
            el('spacing', ppr, before=250 if outline else 0, after=130)
            if outline == 0:
                el('pageBreakBefore', ppr)
                borders = el('pBdr', ppr)
                el('bottom', borders, val='single', sz=15, color=TEAL, space=9)
        if name in ['TableText', 'Small', 'Code', 'CardText']:
            el('spacing', ppr, after=65, line=245, lineRule='auto')
        if name == 'Code':
            el('spacing', ppr, after=0, line=220, lineRule='auto')
        rpr = el('rPr', st)
        el('sz', rpr, val=round(size * 2))
        el('color', rpr, val=color)
        if bold:
            el('b', rpr)
    return root


def field(parent, instruction):
    simple = el('fldSimple', parent, instr=instruction)
    run(simple, '1', size=8, color=MUTED)


def header_footer():
    header = el('hdr')
    label = 'STATE-MACHINE AUDIT' if SOURCE.stem == 'state-machines' else 'TECHNICAL KT'
    p = paragraph(header, f'ENGINEERING  /  {label}', size=8, bold=True, color=MUTED)
    props = p.find(f'{{{W}}}pPr')
    el('bottom', el('pBdr', props), val='single', sz=4, color=LINE, space=8)
    footer = el('ftr')
    p = paragraph(footer, 'qrmenu  |  4cbea80  |  12 Nov 2026', size=8, color=MUTED)
    props = p.find(f'{{{W}}}pPr')
    tabs = el('tabs', props)
    el('tab', tabs, val='right', pos=WIDTH)
    el('top', el('pBdr', props), val='single', sz=4, color=LINE, space=7)
    el('tab', el('r', p))
    run(p, 'PAGE ', size=8, color=MUTED)
    field(p, 'PAGE')
    run(p, ' / ', size=8, color=MUTED)
    field(p, 'NUMPAGES')
    return header, footer


def cover(body, section_titles):
    audit = SOURCE.stem == 'state-machines'
    paragraph(body, 'ENGINEERING  /  DEVELOPER ENABLEMENT', before=400,
              after=200, size=10, color=TEAL, bold=True)
    paragraph(body, 'State-machine\ninventory' if audit else 'Technical\nhandover', style='Title', after=180)
    paragraph(body, 'Implicit workflows and transition guards' if audit else 'Developer knowledge transfer', style='Subtitle', after=80)
    paragraph(body, 'qrmenu  /  states, events, side effects and confirmed gaps' if audit else 'qrmenu  /  source files, data flows and delivery priorities',
              color=MUTED, size=11, after=260)
    tbl = table(body, [3297, 3297, 3296])
    metrics = [('48', 'ACTIVE STATE FAMILIES'), ('49', 'REACHABLE REACT STATE FILES'), ('3', 'SCHEMA-ONLY LIFECYCLES')] if audit else [('160', 'TESTS PASSED'), ('15.5.25', 'NEXT.JS VERSION'), ('P0 → P2', 'ORDERED BACKLOG')]
    for i, (value, label) in enumerate(metrics):
        if i == 0:
            tr = row(tbl)
        td = cell(tr, [3297, 3297, 3296][i], NAVY)
        paragraph(td, value, size=23, color=WHITE, bold=True, after=40)
        paragraph(td, label, size=8, color='B8D6DE', bold=True, after=20)
    paragraph(body, 'INSPECTED  12 November 2026     •     COMMIT  4cbea80',
              size=9, color=MUTED, before=170, after=250)
    paragraph(body, 'READING ROUTE', size=9, color=TEAL, bold=True, after=100)
    descriptions = [
        'Versions, commands and clean-machine dependencies',
        'Sessions, tenant scope, RLS and privileged clients',
        'File ownership and page → API → SQL workflows',
        'Installation order, storage and migration dependencies',
        'Environment variables and scheduled operations',
        'Evidence, ownership and acceptance criteria',
        'Verified checks, debugging and first assignments',
    ]
    if audit:
        descriptions = [
            'What counts as a machine and what the audit covered',
            'Identity, orders, visits, invoices and money recovery',
            'Outbox, reminders, push, stock, stamps and rewards',
            'Extraction, review, design, leave and request budgets',
            'Polling, permissions, audio, previews and interaction',
            'Cross-machine effects, reproduced defects and repair order',
            'Every stateful component, dormant schema and next steps',
        ]
    for i, (title, description) in enumerate(zip(section_titles, descriptions), 1):
        p = paragraph(body, '', after=30, keep=True)
        link = el('hyperlink', p, anchor=f'section_{i}')
        run(link, f'{i:02d}   {title}', bold=True, color=NAVY, size=10.5)
        paragraph(body, f'       {description}', size=9, color=MUTED, after=75)
    paragraph(body, 'START HERE', size=9, bold=True, color=TEAL, before=160, after=50)
    start = ('A stored status rarely describes the whole workflow. Read the guards, timestamps, '
             'operation keys and cross-machine effects before changing a transition.') if audit else (
             'Read the trust boundaries, then trace one write from the page to the API and SQL. '
             'Business rules are enforced in both TypeScript and PostgreSQL.')
    paragraph(body, start, size=10, after=100)
    paragraph(body, 'Evidence scope: local source inspection and automated checks. '
              'Current production state and real provider/device behavior require separate verification.',
              style='Small', after=0)


def html_preview(document):
    """Render the same editable document tree as a print-friendly HTML preview."""
    def value(node, name, attribute='val', default=None):
        found = node.find(f'{{{W}}}{name}') if node is not None else None
        return found.get(f'{{{W}}}{attribute}', default) if found is not None else default

    def render_run(node):
        props = node.find(f'{{{W}}}rPr')
        styles = []
        color = value(props, 'color')
        size = value(props, 'sz')
        font = value(props, 'rFonts', 'ascii')
        if color:
            styles.append(f'color:#{color}')
        if size:
            styles.append(f'font-size:{int(size) / 2}pt')
        if font:
            styles.append(f'font-family:{font},monospace')
        if props is not None and props.find(f'{{{W}}}b') is not None:
            styles.append('font-weight:700')
        text = ''.join(escape(child.text or '') if child.tag == f'{{{W}}}t'
                       else '<br>' if child.tag == f'{{{W}}}br' else '' for child in node)
        return '<span style="' + ';'.join(styles) + '">' + text + '</span>'

    def render(node):
        tag = node.tag.rsplit('}', 1)[-1]
        if tag == 'p':
            props = node.find(f'{{{W}}}pPr')
            style = value(props, 'pStyle', default='Normal')
            rules = []
            spacing = props.find(f'{{{W}}}spacing') if props is not None else None
            if spacing is not None:
                for attr, css in [('before', 'margin-top'), ('after', 'margin-bottom')]:
                    amount = spacing.get(f'{{{W}}}{attr}')
                    if amount:
                        rules.append(f'{css}:{int(amount) / 20}pt')
            if props is not None and props.find(f'{{{W}}}keepNext') is not None:
                rules.append('break-after:avoid')
            children = []
            bookmark = ''
            for child in node:
                if child.tag == f'{{{W}}}r':
                    children.append(render_run(child))
                elif child.tag == f'{{{W}}}hyperlink':
                    anchor = child.get(f'{{{W}}}anchor', '')
                    children.append(f'<a href="#{anchor}">' + ''.join(render_run(r) for r in child) + '</a>')
                elif child.tag == f'{{{W}}}bookmarkStart':
                    bookmark = child.get(f'{{{W}}}name', '')
            content = ''.join(children)
            if not content:
                content = '&nbsp;'
            return f'<p class="{style}" id="{bookmark}" style="' + ';'.join(rules) + '">' + content + '</p>'
        if tag == 'tbl':
            header_rows, body_rows = [], []
            for tr in node.findall(f'{{{W}}}tr'):
                cells = []
                for td in tr.findall(f'{{{W}}}tc'):
                    props = td.find(f'{{{W}}}tcPr')
                    width = value(props, 'tcW', 'w', '9890')
                    fill = value(props, 'shd', 'fill', 'FFFFFF')
                    cells.append(f'<td style="width:{int(width) / WIDTH * 100}%;background:#{fill}">'
                                 + ''.join(render(p) for p in td.findall(f'{{{W}}}p')) + '</td>')
                row_html = '<tr>' + ''.join(cells) + '</tr>'
                props = tr.find(f'{{{W}}}trPr')
                (header_rows if props is not None and props.find(f'{{{W}}}tblHeader') is not None else body_rows).append(row_html)
            return '<table>' + ('<thead>' + ''.join(header_rows) + '</thead>' if header_rows else '') + '<tbody>' + ''.join(body_rows) + '</tbody></table>'
        return ''

    css = '''
@page { size: A4; margin: 17.78mm; }
* { box-sizing: border-box; }
body { color: #26384a; font: 10.5pt/1.133 Calibri, Arial, sans-serif; margin: 0; }
p { margin: 0 0 5pt; white-space: pre-wrap; orphans: 2; widows: 2; }
.Title { font-size: 40pt; font-weight: 700; color: #142c40; line-height: 1.133; }
.Subtitle { font-size: 16pt; color: #607386; }
.Heading1 { font-size: 25pt; font-weight: 700; color: #142c40; break-before: page; break-after: avoid; border-bottom: 2px solid #087e82; padding-bottom: 9pt; margin-bottom: 13pt; }
.Heading2 { font-size: 15pt; font-weight: 700; color: #087e82; margin: 12.5pt 0 6.5pt; break-after: avoid; }
.Heading3 { font-size: 11.5pt; font-weight: 700; color: #142c40; break-after: avoid; }
.Small { font-size: 9pt; color: #607386; }
.Code { font: 8.5pt/1.1 Consolas, monospace; margin: 0; }
.TableText { font-size: 9pt; line-height: 1.13; }
.CardText { font-size: 10pt; line-height: 1.13; }
.ListText { padding-left: 11.5pt; text-indent: -11.5pt; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; margin: 0; }
td { border: .5pt solid #dce5ec; padding: 5pt 7pt; vertical-align: top; overflow-wrap: anywhere; }
tr { break-inside: avoid; }
thead { display: table-header-group; }
a { color: inherit; text-decoration: none; }
@media screen { body { max-width: 794px; margin: 35px auto; padding: 50px; background: white; box-shadow: 0 4px 30px #1b3b5b18; } html { background: #e8eef3; } .Heading1 { margin-top: 70px; } }
'''
    body = document.find(f'{{{W}}}body')
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + escape(SOURCE.stem.replace('-', ' ').title()) + '</title><style>' + css + '</style></head><body>' + ''.join(render(n) for n in body) + '</body></html>'


def build():
    source = SOURCE.read_text(encoding='utf-8')
    lines = source.splitlines()
    titles = [re.sub(r'^## \d+\. ', '', line) for line in lines if re.match(r'^## \d+\.', line)]
    document = el('document')
    body = el('body', document)
    cover(body, titles)
    index = 0
    section = 0
    # Cover replaces the Markdown title and source metadata.
    while index < len(lines) and not lines[index].startswith('## '):
        index += 1
    while index < len(lines):
        line = lines[index]
        if not line.strip():
            index += 1
            continue
        if line.startswith('## '):
            section += 1
            text = re.sub(r'^## \d+\. ', '', line)
            p = paragraph(body, f'{section:02d}  {text}', style='Heading1')
            start = el('bookmarkStart', p, id=section, name=f'section_{section}')
            # Bookmarks enclose their complete heading, for native Word navigation.
            p.remove(start)
            p.insert(1, start)
            el('bookmarkEnd', p, id=section)
            index += 1
            continue
        if line.startswith('### '):
            paragraph(body, line[4:], style='Heading2')
            index += 1
            continue
        if line.startswith('```'):
            language = line[3:]
            index += 1
            code = []
            while index < len(lines) and not lines[index].startswith('```'):
                code.append(lines[index])
                index += 1
            code_block(body, code, language)
            index += 1
            continue
        if line.startswith('|'):
            rows = []
            while index < len(lines) and lines[index].startswith('|'):
                values = [v.strip() for v in lines[index].strip().strip('|').split('|')]
                if not all(re.fullmatch(r':?-+:?', v.replace(' ', '')) for v in values):
                    rows.append(values)
                index += 1
            if rows[0][0] == 'Priority / owner':
                for task_index, values in enumerate(rows[1:], 1):
                    priority_card(body, values, task_index)
            else:
                render_table(body, rows)
            continue
        bullet = re.match(r'^- (.*)', line)
        numbered = re.match(r'^(\d+)\. (.*)', line)
        if bullet or numbered:
            text = ('•  ' + bullet.group(1)) if bullet else (numbered.group(1) + '.  ' + numbered.group(2))
            p = paragraph(body, text, style='ListText', after=80)
            props = p.find(f'{{{W}}}pPr')
            el('ind', props, left=230, hanging=230)
            index += 1
            continue
        parts = [line]
        index += 1
        while index < len(lines) and lines[index].strip() and not re.match(r'^(#{1,3} |\||```|- |\d+\. )', lines[index]):
            parts.append(lines[index])
            index += 1
        paragraph(body, ' '.join(parts))

    props = el('sectPr', body)
    ref = el('headerReference', props, type='default')
    ref.set(f'{{{R}}}id', 'rIdHeader')
    ref = el('footerReference', props, type='default')
    ref.set(f'{{{R}}}id', 'rIdFooter')
    el('pgSz', props, w=11906, h=16838)
    el('pgMar', props, top=1008, right=1008, bottom=1008, left=1008, header=420, footer=420, gutter=0)
    el('titlePg', props)
    el('cols', props, space=720)

    header, footer = header_footer()
    settings = el('settings')
    el('zoom', settings, percent=100)
    el('defaultTabStop', settings, val=720)
    el('updateFields', settings, val='true')
    compat = el('compat', settings)
    el('compatSetting', compat, name='compatibilityMode', uri='http://schemas.microsoft.com/office/word', val=15)

    types = ET.Element('Types', xmlns='http://schemas.openxmlformats.org/package/2006/content-types')
    for ext, content in [('rels', 'application/vnd.openxmlformats-package.relationships+xml'), ('xml', 'application/xml')]:
        ET.SubElement(types, 'Default', Extension=ext, ContentType=content)
    for name, content in [('document', 'document.main'), ('styles', 'styles'), ('settings', 'settings'), ('header1', 'header'), ('footer1', 'footer')]:
        ET.SubElement(types, 'Override', PartName=f'/word/{name}.xml',
                      ContentType=f'application/vnd.openxmlformats-officedocument.wordprocessingml.{content}+xml')
    ET.SubElement(types, 'Override', PartName='/docProps/core.xml',
                  ContentType='application/vnd.openxmlformats-package.core-properties+xml')

    rels = ET.Element('Relationships', xmlns=REL)
    ET.SubElement(rels, 'Relationship', Id='rIdDocument', Type=f'{R}/officeDocument', Target='word/document.xml')
    ET.SubElement(rels, 'Relationship', Id='rIdCore', Type='http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', Target='docProps/core.xml')
    docrels = ET.Element('Relationships', xmlns=REL)
    for relid, kind, target in [('rIdStyles', 'styles', 'styles.xml'), ('rIdSettings', 'settings', 'settings.xml'), ('rIdHeader', 'header', 'header1.xml'), ('rIdFooter', 'footer', 'footer1.xml')]:
        ET.SubElement(docrels, 'Relationship', Id=relid, Type=f'{R}/{kind}', Target=target)

    title = 'State-machine Inventory' if SOURCE.stem == 'state-machines' else 'Technical Handover'
    core = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/">'
            f'<dc:title>{title} | qrmenu</dc:title>'
            '<dc:subject>Developer KT, important files, pending work and delivery priorities</dc:subject>'
            '<dc:creator>Engineering</dc:creator></cp:coreProperties>')
    normalize_properties(document)
    normalize_properties(header)
    normalize_properties(footer)
    parts = {'[Content_Types].xml': xml(types), '_rels/.rels': xml(rels),
             'word/document.xml': xml(document), 'word/styles.xml': xml(normalize_properties(styles_xml())),
             'word/settings.xml': xml(settings), 'word/_rels/document.xml.rels': xml(docrels),
             'word/header1.xml': xml(header), 'word/footer1.xml': xml(footer),
             'docProps/core.xml': core.encode('utf-8')}
    with zipfile.ZipFile(OUTPUT, 'w', zipfile.ZIP_DEFLATED) as package:
        for name, content in parts.items():
            package.writestr(name, content)
    # Structural checks catch malformed XML and incomplete conversion immediately.
    for name, content in parts.items():
        ET.fromstring(content)
    assert section == 7
    text = ' '.join(t.text or '' for t in document.iter(f'{{{W}}}t'))
    required_strings = ['160 passed', 'Fix empty-menu onboarding', 'Fix empty employee directory',
                        'supabase/phase-order-reliability.sql', 'ACCEPTANCE CRITERIA', 'P2']
    if SOURCE.stem == 'state-machines':
        required_strings = ['A01', 'A36', 'U01', 'U12', 'S01', 'S03', 'same key retry: 409']
    for required in required_strings:
        assert required in text, required
    OUTPUT.with_suffix('.html').write_text(html_preview(document), encoding='utf-8')
    print(f'Created {OUTPUT.name}: {OUTPUT.stat().st_size:,} bytes; {section} sections; editable text and tables.')


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--output', type=Path, default=OUTPUT)
    args = parser.parse_args()
    SOURCE, OUTPUT = args.source.resolve(), args.output.resolve()
    build()
