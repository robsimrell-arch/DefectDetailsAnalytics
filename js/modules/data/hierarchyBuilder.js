/**
 * HierarchyBuilder - 5-level drill-down tree construction, multi-target token search, and hierarchy filtering.
 */
class HierarchyBuilder {
  static parseDate(dateStr) {
    if (!dateStr) return 0;
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  }

  static normalizeDateKey(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      const pad = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
    return String(dateStr).trim().toLowerCase().replace(/:\d{2}(\s*[ap]m)/i, '$1');
  }

  static isValidSerialNo(sn) {
    if (!sn && sn !== 0) return false;
    const str = String(sn).trim().toUpperCase();
    const invalid = new Set(['', '-', 'N/A', 'NA', 'NONE', '[NONE]', 'UNKNOWN', 'NULL', 'UNDEFINED']);
    return !invalid.has(str);
  }

  static deriveCustomer(r, parentPart, serialNo) {
    let c = (r.customer || r['Customer'] || r['Customer Name'] || r['Customer Code'] || '').toString().trim().toUpperCase();
    if (c && c !== 'UNK' && c !== 'UNKNOWN') {
      return c.substring(0, 3);
    }

    const p = (parentPart || '').toString().trim().toUpperCase();
    const s = (serialNo || '').toString().trim().toUpperCase();

    const cleanP = p.replace(/[^A-Z]/g, '');
    if (cleanP.length >= 3) {
      return cleanP.substring(0, 3);
    }

    const matchS = s.match(/[0-9]{2,4}([A-Z]{3})[0-9]/);
    if (matchS) {
      return matchS[1].substring(0, 3);
    }

    if (p.length >= 3) {
      return p.substring(0, 3);
    }

    return 'UNK';
  }

  static buildSearchStr(rec) {
    let fixTerms = 'pending';
    if (rec.confirmedFix === 'Yes') {
      fixTerms = 'yes confirmed solution fix';
    } else if (rec.confirmedFix === 'No') {
      fixTerms = 'no failed fix';
    } else if (rec.confirmedFix === 'False Fail') {
      fixTerms = 'false fail fix';
    } else if (rec.confirmedFix === 'Possible False Fail') {
      fixTerms = 'possible false fail fix';
    }
    return `${rec.customer} ${rec.parentPartNo} ${rec.processRecorded} ${rec.defectDescription} ${rec.refDes} ${rec.serialNo} ${rec.defectComment} ${rec.failureComment} ${rec.failureDescription} ${rec.repairComment} ${rec.repairDescription} ${rec.fixComment} ${rec.confirmedBy || ''} ${rec.whoFailed} ${rec.debugTech} ${rec.repairTech} ${rec.failureCode} ${rec.defectCode} ${rec.repairCode} ${fixTerms}`.toLowerCase();
  }

  static getField(r, ...aliases) {
    if (!r || typeof r !== 'object') return '';
    for (const a of aliases) {
      if (r[a] !== undefined && r[a] !== null && String(r[a]).trim() !== '') {
        return String(r[a]).trim();
      }
    }
    const normalizedTargets = aliases.map(a => a.toLowerCase().replace(/[^a-z0-9]/g, ''));
    for (const key of Object.keys(r)) {
      const cleanKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (normalizedTargets.includes(cleanKey)) {
        if (r[key] !== undefined && r[key] !== null && String(r[key]).trim() !== '') {
          return String(r[key]).trim();
        }
      }
    }
    return '';
  }

  static normalizeRecord(r, idx) {
    if (
      r && typeof r === 'object' &&
      r.customer !== undefined &&
      r.parentPartNo !== undefined &&
      r.defectDescription !== undefined &&
      r._searchStr !== undefined &&
      r._timestamp !== undefined
    ) {
      r.id = r.id || (idx + 1);
      if (!r.processRecorded) r.processRecorded = 'UNSPECIFIED PROCESS';
      if (!r.refDes) r.refDes = '[Unassigned Ref Des]';
      if (!r.confirmedFix) r.confirmedFix = 'Pending';
      if (r.fixComment === undefined || r.fixComment === null) r.fixComment = '';
      if (r.confirmedBy === undefined || r.confirmedBy === null) r.confirmedBy = '';
      if (r.updatedBy === undefined || r.updatedBy === null) r.updatedBy = '';
      if (r._confirmedTimestamp === undefined) {
        r._confirmedTimestamp = r.confirmedAt ? HierarchyBuilder.parseDate(r.confirmedAt) : 0;
      }
      return r;
    }

    const parentPart = HierarchyBuilder.getField(r, 'parentPartNo', 'Parent Part No.', 'Parent Part No', 'Parent Part Number', 'ParentPartNo', 'Part Number', 'Part No') || 'UNKNOWN';
    const refDesRaw = HierarchyBuilder.getField(r, 'refDes', 'Ref Des', 'RefDes', 'Reference Designator', 'Ref_Des');
    const serialNo = HierarchyBuilder.getField(r, 'serialNo', 'Serial No.', 'Serial No', 'Serial Number', 'SerialNo', 'SN');
    const faDate = HierarchyBuilder.getField(r, 'faDate', 'F.A. Date', 'FA Date', 'Date', 'fa_date');
    const processRecorded = HierarchyBuilder.getField(r, 'processRecorded', 'Process Recorded', 'Process', 'Operation') || 'UNSPECIFIED PROCESS';
    const customer = HierarchyBuilder.deriveCustomer(r, parentPart, serialNo);

    const failureComment = HierarchyBuilder.getField(r,
      'failureComment', 'Failure Comment', 'Failure Comments', 'Failure_Comment',
      'Fail Comment', 'Fail Comments', 'Failed Steps', 'Failed Step', 'Test Comment', 'Test Comments',
      'Failure Details', 'Failure Log', 'Test Failure', 'Fail Details', 'Comment 1'
    );

    const defectComment = HierarchyBuilder.getField(r,
      'defectComment', 'Defect Comment', 'Defect Comments', 'Defect_Comment', 'Comment', 'Comments',
      'Debug Comment', 'Debug Comments', 'Technician Comment', 'Comment 2'
    );

    const repairComment = HierarchyBuilder.getField(r,
      'repairComment', 'Repair Comment', 'Repair Comments', 'Repair_Comment', 'Rework Comment', 'Rework Comments'
    );

    const failureDescription = HierarchyBuilder.getField(r,
      'failureDescription', 'Failure Description', 'Failure Desc', 'Fail Description', 'Failure Mode'
    );

    const defectDescription = HierarchyBuilder.getField(r,
      'defectDescription', 'Defect Description', 'Defect Desc', 'Defect'
    ) || 'UNSPECIFIED DEFECT';

    const defectQuantity = parseInt(HierarchyBuilder.getField(r, 'defectQuantity', 'Defect Quantity', 'Defect Qty', 'Qty') || 1, 10) || 1;

    const rec = {
      id: r.id || (idx + 1),
      customer: customer,
      parentPartNo: parentPart,
      processRecorded: processRecorded,
      serialNo: serialNo,
      faDate: faDate,
      whoFailed: HierarchyBuilder.getField(r, 'whoFailed', 'Who Failed', 'Inspector', 'Operator'),
      failureCode: HierarchyBuilder.getField(r, 'failureCode', 'Failure Code'),
      failureDescription: failureDescription,
      failureComment: failureComment,
      defectCode: HierarchyBuilder.getField(r, 'defectCode', 'Defect Code'),
      defectDescription: defectDescription,
      debugTech: HierarchyBuilder.getField(r, 'debugTech', 'Debug Tech', 'Technician'),
      defectComment: defectComment,
      defectQuantity: defectQuantity,
      refDes: refDesRaw ? refDesRaw : '[Unassigned Ref Des]',
      repairCode: HierarchyBuilder.getField(r, 'repairCode', 'Repair Code'),
      repairDescription: HierarchyBuilder.getField(r, 'repairDescription', 'Repair Description'),
      repairTech: HierarchyBuilder.getField(r, 'repairTech', 'Repair Tech'),
      repairComment: repairComment,
      confirmedFix: r.confirmedFix || 'Pending',
      confirmedBy: r.confirmedBy || '',
      updatedBy: r.updatedBy || '',
      fixComment: r.fixComment || '',
      confirmedAt: r.confirmedAt || r.updatedAt || null
    };

    rec._timestamp = HierarchyBuilder.parseDate(rec.faDate);
    rec._confirmedTimestamp = rec.confirmedAt ? HierarchyBuilder.parseDate(rec.confirmedAt) : 0;
    rec._searchStr = HierarchyBuilder.buildSearchStr(rec);

    return rec;
  }

  static formatMultiValuePaste(rawText) {
    if (!rawText || typeof rawText !== 'string') return null;
    const multiLineRegex = /[\r\n\t]/;
    if (!multiLineRegex.test(rawText)) return null;

    const splitRegex = /[\r\n\t]+/;
    const parts = rawText
      .split(splitRegex)
      .map(s => s.trim())
      .filter(s => s.length > 0);

    if (parts.length === 0) return '';
    if (parts.length === 1) return parts[0];
    return parts.join(', ');
  }

  static applyFormattedPaste(inputEl, event, rawText) {
    const formatted = HierarchyBuilder.formatMultiValuePaste(rawText);
    if (formatted === null || !inputEl) return false;

    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }

    const val = inputEl.value || '';
    const start = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : val.length;
    const end = typeof inputEl.selectionEnd === 'number' ? inputEl.selectionEnd : val.length;
    const before = val.slice(0, start);
    const after = val.slice(end);

    const endsWithDelimRegex = /[,;|]\s*$/;
    const startsWithDelimRegex = /^\s*[,;|]/;
    const prefix = (before.trim() && formatted && !endsWithDelimRegex.test(before)) ? ', ' : '';
    const suffix = (after.trim() && formatted && !startsWithDelimRegex.test(after)) ? ', ' : '';

    const inserted = prefix + formatted + suffix;
    inputEl.value = before + inserted + after;

    const newCursorPos = before.length + inserted.length;
    if (typeof inputEl.setSelectionRange === 'function') {
      inputEl.setSelectionRange(newCursorPos, newCursorPos);
    }
    return true;
  }

  static getSearchableText(rec, target) {
    if (!rec) return '';
    if (target === 'all') {
      return rec._searchStr || '';
    } else if (target === 'refDes') {
      return (rec.refDes || '').toLowerCase();
    } else if (target === 'serialNo') {
      return (rec.serialNo || '').toLowerCase();
    } else if (target === 'defectDescription') {
      return (rec.defectDescription || '').toLowerCase();
    } else if (target === 'process') {
      return (rec.processRecorded || '').toLowerCase();
    } else if (target === 'failureComments') {
      return `${rec.failureComment || ''} ${rec.failureDescription || ''}`.toLowerCase();
    } else if (target === 'comments') {
      return `${rec.defectComment || ''} ${rec.failureComment || ''} ${rec.repairComment || ''} ${rec.fixComment || ''} ${rec.failureDescription || ''} ${rec.repairDescription || ''}`.toLowerCase();
    } else if (target === 'parts') {
      return `${rec.parentPartNo || ''} ${rec.customer || ''}`.toLowerCase();
    }
    return rec._searchStr || '';
  }

  static parseSearchGroups(query, target = 'all') {
    if (!query || typeof query !== 'string') return [];

    const tokenRegex = /"([^"]+)"|'([^']+)'|([,;|\t\r\n]+)|([^\s"',;|\t\r\n]+)/g;
    const items = [];
    let match;
    let hasRealTerm = false;

    while ((match = tokenRegex.exec(query)) !== null) {
      if (match[1] !== undefined || match[2] !== undefined) {
        const quoted = (match[1] !== undefined ? match[1] : match[2]).trim().toLowerCase();
        if (quoted) {
          items.push({ type: 'term', value: quoted });
          hasRealTerm = true;
        }
      } else if (match[3] !== undefined) {
        items.push({ type: 'or' });
      } else if (match[4] !== undefined) {
        const word = match[4].trim().toLowerCase();
        if (!word) continue;
        if (word === 'or') {
          items.push({ type: 'or_word', value: word });
        } else {
          items.push({ type: 'term', value: word });
          hasRealTerm = true;
        }
      }
    }

    if (items.length === 0) return [];

    const rawGroups = [];
    if (target === 'serialNo') {
      if (!hasRealTerm) {
        for (let i = 0; i < items.length; i++) {
          if (items[i].type === 'or_word') {
            rawGroups.push(['or']);
            break;
          }
        }
      } else {
        for (let i = 0; i < items.length; i++) {
          if (items[i].type === 'term') {
            rawGroups.push([items[i].value]);
          }
        }
      }
    } else {
      let currentGroup = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type === 'term') {
          currentGroup.push(item.value);
        } else if (item.type === 'or') {
          if (currentGroup.length > 0) {
            rawGroups.push(currentGroup);
            currentGroup = [];
          }
        } else if (item.type === 'or_word') {
          if (currentGroup.length > 0) {
            rawGroups.push(currentGroup);
            currentGroup = [];
          } else if (rawGroups.length === 0 && !hasRealTerm) {
            currentGroup.push('or');
          }
        }
      }
      if (currentGroup.length > 0) {
        rawGroups.push(currentGroup);
      }
    }

    const deduped = [];
    const seen = new Set();
    for (let i = 0; i < rawGroups.length; i++) {
      const grp = rawGroups[i];
      if (!grp || grp.length === 0) continue;
      const key = grp.join('\u0000');
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(grp);
      }
    }
    return deduped;
  }

  static parseSearchTokens(query, target = 'all') {
    const groups = HierarchyBuilder.parseSearchGroups(query, target);
    const seen = new Set();
    const tokens = [];
    for (let i = 0; i < groups.length; i++) {
      for (let j = 0; j < groups[i].length; j++) {
        const tok = groups[i][j];
        if (tok && !seen.has(tok)) {
          seen.add(tok);
          tokens.push(tok);
        }
      }
    }
    return tokens;
  }

  static matchesSearchGroups(rec, target, groups) {
    if (!groups || groups.length === 0) return true;
    const str = HierarchyBuilder.getSearchableText(rec, target);
    if (!str) return false;

    for (let i = 0; i < groups.length; i++) {
      const group = groups[i];
      let allMatch = true;
      for (let j = 0; j < group.length; j++) {
        if (!str.includes(group[j])) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) return true;
    }
    return false;
  }

  static matchesSearchTokens(rec, target, tokens) {
    if (!tokens || tokens.length === 0) return true;
    const str = HierarchyBuilder.getSearchableText(rec, target);
    if (!str) return false;

    for (let i = 0; i < tokens.length; i++) {
      if (!str.includes(tokens[i])) return false;
    }
    return true;
  }

  static buildTree(records, treeMetric = 'records', dateFilterFn = null, fixFilter = 'all', searchQuery = '', searchTarget = 'all') {
    let filtered = records;

    if (typeof dateFilterFn === 'function') {
      filtered = filtered.filter(r => dateFilterFn(r.faDate));
    }

    if (fixFilter !== 'all') {
      filtered = filtered.filter(r => r.confirmedFix === fixFilter);
    }

    if (searchQuery) {
      const groups = HierarchyBuilder.parseSearchGroups(searchQuery, searchTarget);
      if (groups.length > 0) {
        filtered = filtered.filter(r => HierarchyBuilder.matchesSearchGroups(r, searchTarget, groups));
      }
    }

    const custMap = new Map();

    filtered.forEach(rec => {
      const cust = rec.customer;
      const part = rec.parentPartNo;
      const proc = rec.processRecorded || 'UNSPECIFIED PROCESS';
      const desc = rec.defectDescription;
      const ref = rec.refDes;
      const qty = rec.defectQuantity;
      const rawSn = (rec.serialNo || '').toString().trim().toUpperCase();
      const isValidSn = HierarchyBuilder.isValidSerialNo(rawSn);

      if (!custMap.has(cust)) {
        custMap.set(cust, { name: cust, recordCount: 0, totalQty: 0, snSet: new Set(), partsMap: new Map() });
      }
      const custNode = custMap.get(cust);
      custNode.recordCount += 1;
      custNode.totalQty += qty;
      if (isValidSn) custNode.snSet.add(rawSn);

      if (!custNode.partsMap.has(part)) {
        custNode.partsMap.set(part, { name: part, recordCount: 0, totalQty: 0, snSet: new Set(), procMap: new Map() });
      }
      const partNode = custNode.partsMap.get(part);
      partNode.recordCount += 1;
      partNode.totalQty += qty;
      if (isValidSn) partNode.snSet.add(rawSn);

      if (!partNode.procMap.has(proc)) {
        partNode.procMap.set(proc, { name: proc, recordCount: 0, totalQty: 0, snSet: new Set(), descMap: new Map() });
      }
      const procNode = partNode.procMap.get(proc);
      procNode.recordCount += 1;
      procNode.totalQty += qty;
      if (isValidSn) procNode.snSet.add(rawSn);

      if (!procNode.descMap.has(desc)) {
        procNode.descMap.set(desc, { name: desc, recordCount: 0, totalQty: 0, snSet: new Set(), refMap: new Map() });
      }
      const descNode = procNode.descMap.get(desc);
      descNode.recordCount += 1;
      descNode.totalQty += qty;
      if (isValidSn) descNode.snSet.add(rawSn);

      if (!descNode.refMap.has(ref)) {
        descNode.refMap.set(ref, { name: ref, recordCount: 0, totalQty: 0, snSet: new Set() });
      }
      const refNode = descNode.refMap.get(ref);
      refNode.recordCount += 1;
      refNode.totalQty += qty;
      if (isValidSn) refNode.snSet.add(rawSn);
    });

    const isSNMode = treeMetric === 'uniqueSN';
    const alphaSort = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    const countSort = isSNMode
      ? (a, b) => (b.uniqueSNCount - a.uniqueSNCount) || (b.recordCount - a.recordCount) || (b.totalQty - a.totalQty) || alphaSort(a, b)
      : (a, b) => (b.recordCount - a.recordCount) || (b.totalQty - a.totalQty) || (b.uniqueSNCount - a.uniqueSNCount) || alphaSort(a, b);

    const tree = Array.from(custMap.values()).map(cust => {
      const parts = Array.from(cust.partsMap.values()).map(part => {
        const procs = Array.from(part.procMap.values()).map(proc => {
          const descs = Array.from(proc.descMap.values()).map(desc => {
            const refs = Array.from(desc.refMap.values()).map(ref => {
              const uniqueSNCount = ref.snSet ? ref.snSet.size : 0;
              if (ref.snSet) ref.snSet.clear();
              return {
                name: ref.name,
                recordCount: ref.recordCount,
                totalQty: ref.totalQty,
                uniqueSNCount
              };
            }).sort(countSort);

            const descUniqueSN = desc.snSet ? desc.snSet.size : 0;
            if (desc.snSet) desc.snSet.clear();
            return {
              name: desc.name,
              recordCount: desc.recordCount,
              totalQty: desc.totalQty,
              uniqueSNCount: descUniqueSN,
              children: refs
            };
          }).sort(countSort);

          const procUniqueSN = proc.snSet ? proc.snSet.size : 0;
          if (proc.snSet) proc.snSet.clear();
          return {
            name: proc.name,
            recordCount: proc.recordCount,
            totalQty: proc.totalQty,
            uniqueSNCount: procUniqueSN,
            children: descs
          };
        }).sort(countSort);

        const partUniqueSN = part.snSet ? part.snSet.size : 0;
        if (part.snSet) part.snSet.clear();
        return {
          name: part.name,
          recordCount: part.recordCount,
          totalQty: part.totalQty,
          uniqueSNCount: partUniqueSN,
          children: procs
        };
      }).sort(alphaSort);

      const custUniqueSN = cust.snSet ? cust.snSet.size : 0;
      if (cust.snSet) cust.snSet.clear();
      return {
        name: cust.name,
        recordCount: cust.recordCount,
        totalQty: cust.totalQty,
        uniqueSNCount: custUniqueSN,
        children: parts
      };
    }).sort(countSort);

    return tree;
  }

  static buildTreeNodeMap(tree) {
    const map = new Map();

    const traverse = (node, level, parentKey, custName, partName, procName, descName) => {
      let key = '';
      let customer = custName;
      let parentPartNo = partName;
      let processRecorded = procName;
      let defectDescription = descName;
      let refDes = '';

      if (level === 1) {
        key = `c:${node.name}`;
        customer = node.name;
      } else if (level === 2) {
        key = `${parentKey}>p:${node.name}`;
        parentPartNo = node.name;
      } else if (level === 3) {
        key = `${parentKey}>pr:${node.name}`;
        processRecorded = node.name;
      } else if (level === 4) {
        key = `${parentKey}>d:${node.name}`;
        defectDescription = node.name;
      } else if (level === 5) {
        key = `${parentKey}>r:${node.name}`;
        refDes = node.name;
      }

      node.key = key;
      node.level = level;
      node.parentKey = parentKey;
      node.customer = customer;
      node.parentPartNo = parentPartNo;
      node.processRecorded = processRecorded;
      node.defectDescription = defectDescription;
      node.refDes = refDes;

      const childKeys = [];

      if (Array.isArray(node.children)) {
        node.children.forEach(child => {
          const childInfo = traverse(child, level + 1, key, customer, parentPartNo, processRecorded, defectDescription);
          childKeys.push(childInfo.key);
        });
      }

      const nodeInfo = {
        key,
        level,
        name: node.name,
        customer,
        parentPartNo,
        processRecorded,
        defectDescription,
        refDes,
        parentKey,
        childKeys,
        recordCount: node.recordCount,
        totalQty: node.totalQty,
        uniqueSNCount: node.uniqueSNCount
      };

      map.set(key, nodeInfo);
      return nodeInfo;
    };

    if (Array.isArray(tree)) {
      tree.forEach(cust => traverse(cust, 1, null, '', '', '', ''));
    }

    return map;
  }
}

window.DefectApp = window.DefectApp || {};
window.DefectApp.HierarchyBuilder = HierarchyBuilder;
