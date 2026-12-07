import { API_BASE_URL } from '../../../config/api.js';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import ExcelJS from 'exceljs';
import { Calendar, Download, Loader2, Plus, RefreshCw, Save, Trash2, Upload } from 'lucide-react';
import { toast } from 'react-toastify';
import RegisterViewSwitch from './RegisterViewSwitch';
import RegisterDashboardPage from './RegisterDashboardPage';

const createInvoice = () => ({ transaction_date: new Date().toISOString().slice(0, 10), invoice_no: '', customer_name: '', sales_type: '' });
const createItem = () => ({ particular: '', quantity: '', uom: '', rate: '', gst_percentage: '' });
const columns = ['DATE', 'INVOICE NO', 'PARTY NAME', 'SALES TYPE', 'PARTICULAR', 'QTY', 'UOM', 'RATE', 'SALE AMOUNT', 'GST %', 'TOTAL'];
const uomsBySalesType = { supply: ['NOS', 'KGS', 'LITRE', 'LS'], service: ['NOS', 'SQFT', 'SQMETER', 'SQINCHE'] };
const cellInput = 'w-full min-w-[92px] rounded border border-gray-300 bg-white px-2 py-2 text-sm';
const money = value => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const SalesRegisterGrid = () => {
  const [invoice, setInvoice] = useState(createInvoice);
  const [items, setItems] = useState([createItem()]);
  const [sales, setSales] = useState([]);
  const [financialYears, setFinancialYears] = useState([]);
  const [selectedYear, setSelectedYear] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [viewMode, setViewMode] = useState('table');
  const [importing, setImporting] = useState(false);
  const importFileRef = useRef(null);

  const fetchSales = useCallback(async (yearId = selectedYear) => {
    if (!yearId) return;
    setLoading(true);
    try {
      const response = await axios.get(`${API_BASE_URL}/finance/sales-registers?finance_year_id=${yearId}`);
      setSales(response.data.data?.records || []);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to fetch sales');
      setSales([]);
    } finally {
      setLoading(false);
    }
  }, [selectedYear]);

  const syncBankStatements = async (yearId = selectedYear) => {
    if (!yearId) return toast.warning('Please select a financial year first');
    setSyncing(true);
    try {
      const response = await axios.get(`${API_BASE_URL}/finance/sync-bank-statement?finance_year_id=${yearId}`);
      const data = response.data.data || {};
      if (data.synced_sales || data.synced_purchase) toast.success(`Bank data synced. Sales: ${data.synced_sales || 0}, Purchase: ${data.synced_purchase || 0}`);
      else toast.info('No new data to sync from bank statements');
      await fetchSales(yearId);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to sync bank statements');
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    const loadYears = async () => {
      try {
        const response = await axios.get(`${API_BASE_URL}/finance/financial-years`);
        const years = response.data.data || response.data || [];
        setFinancialYears(years);
        const activeYear = years.find(year => year.is_active === 1 || year.is_active === true);
        if (activeYear) setSelectedYear(String(activeYear.id));
      } catch (error) {
        toast.error(error.response?.data?.message || 'Failed to fetch financial years');
      }
    };
    loadYears();
  }, []);

  useEffect(() => { if (selectedYear) fetchSales(selectedYear); }, [fetchSales, selectedYear]);

  const updateItem = (index, field, value) => setItems(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item));
  const setSalesType = value => {
    setInvoice(current => ({ ...current, sales_type: value }));
    setItems(current => current.map(item => ({ ...item, uom: '' })));
  };
  const amountsFor = item => {
    const saleAmount = Math.round(Number(item.quantity || 0) * Number(item.rate || 0) * 100) / 100;
    const gstAmount = Math.round(saleAmount * Number(item.gst_percentage || 0)) / 100;
    return { saleAmount, gstAmount, total: Math.round((saleAmount + gstAmount) * 100) / 100 };
  };

  const saveInvoice = async event => {
    event.preventDefault();
    if (!selectedYear) return toast.error('Select a financial year');
    if (!invoice.transaction_date || !invoice.invoice_no.trim() || !invoice.customer_name.trim() || !['supply', 'service'].includes(invoice.sales_type)) return toast.error('Date, invoice number, party name and sales type are required');
    if (!items.length || items.some(item => !item.particular.trim() || !item.uom || !item.quantity || item.rate === '' || Number(item.quantity) <= 0 || Number(item.rate) < 0 || Number(item.gst_percentage || 0) < 0 || Number(item.gst_percentage || 0) > 100)) {
      return toast.error('Each particular needs a valid UOM, positive quantity, valid rate and GST percentage from 0 to 100');
    }

    setSaving(true);
    try {
      const user = JSON.parse(sessionStorage.getItem('user') || '{}');
      const response = await axios.post(`${API_BASE_URL}/finance/create-sales-invoice`, {
        ...invoice,
        finance_year_id: selectedYear,
        created_by: user.id || user.user_id || 1,
        items: items.map(item => ({
          ...item,
          quantity: Number(item.quantity),
          rate: Number(item.rate),
          gst_percentage: Number(item.gst_percentage || 0),
          supply: invoice.sales_type === 'supply',
          service: invoice.sales_type === 'service'
        }))
      });
      toast.success(`Invoice saved with ${response.data.data.item_count} particular(s)`);
      setInvoice(createInvoice());
      setItems([createItem()]);
      await fetchSales();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to save sales invoice');
    } finally {
      setSaving(false);
    }
  };

  const downloadImportTemplate = async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Sales Register');
    sheet.columns = [
      { header: 'Date', key: 'transaction_date', width: 14 },
      { header: 'Invoice No', key: 'invoice_no', width: 18 },
      { header: 'Party Name', key: 'customer_name', width: 24 },
      { header: 'Sales Type', key: 'sales_type', width: 16 },
      { header: 'Particular', key: 'particular', width: 32 },
      { header: 'Qty', key: 'quantity', width: 12 },
      { header: 'UOM', key: 'uom', width: 12 },
      { header: 'Rate', key: 'rate', width: 14 },
      { header: 'GST %', key: 'gst_percentage', width: 12 }
    ];
    sheet.addRow({
      transaction_date: new Date().toISOString().slice(0, 10),
      invoice_no: 'INV-001',
      customer_name: 'Party name',
      sales_type: 'supply',
      particular: 'Item description',
      quantity: 1,
      uom: 'NOS',
      rate: 100,
      gst_percentage: 18
    });
    sheet.getRow(1).font = { bold: true };
    const buffer = await workbook.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Sales_Register_Import_Template.xlsx';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExcelImport = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    if (!file.name.toLowerCase().endsWith('.xlsx')) return toast.error('Choose an .xlsx Excel file');
    if (file.size > 10 * 1024 * 1024) return toast.error('Excel file must be 10 MB or smaller');
    if (!selectedYear) return toast.error('Select a financial year before importing sales');

    setImporting(true);
    try {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await file.arrayBuffer());
      const sheet = workbook.worksheets.find(worksheet => worksheet.rowCount > 0);
      if (!sheet) throw new Error('The workbook contains no data sheet');

      const normalizeHeader = value => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      const headers = new Map();
      sheet.getRow(1).eachCell((cell, column) => headers.set(normalizeHeader(cell.text), column));
      const fields = [
        ['transaction_date', ['date', 'transactiondate']],
        ['invoice_no', ['invoiceno', 'invoicenumber']],
        ['customer_name', ['partyname', 'customername', 'customer']],
        ['sales_type', ['salestype', 'type']],
        ['particular', ['particular', 'description']],
        ['quantity', ['qty', 'quantity']],
        ['uom', ['uom', 'unit']],
        ['rate', ['rate']],
        ['gst_percentage', ['gst', 'gstpercentage', 'gstpercent']]
      ];
      const columnsByField = new Map(fields.map(([field, aliases]) => [
        field,
        aliases.map(alias => headers.get(alias)).find(Boolean)
      ]));
      const required = ['transaction_date', 'invoice_no', 'customer_name', 'sales_type', 'particular', 'quantity', 'uom', 'rate'];
      const missing = required.filter(field => !columnsByField.get(field));
      if (missing.length) throw new Error(`Missing columns: ${missing.join(', ')}`);

      const cellValue = cell => {
        if (cell.value instanceof Date) {
          const date = cell.value;
          return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
        }
        if (cell.value && typeof cell.value === 'object') {
          if (Array.isArray(cell.value.richText)) return cell.value.richText.map(part => part.text).join('').trim();
          return String(cell.value.text || '').trim();
        }
        return cell.value === null || cell.value === undefined ? '' : String(cell.value).trim();
      };
      const parseDate = value => {
        const text = String(value || '').trim();
        let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (match) {
          const [, yearText, monthText, dayText] = match;
          const date = new Date(Date.UTC(Number(yearText), Number(monthText) - 1, Number(dayText)));
          return date.getUTCFullYear() === Number(yearText) && date.getUTCMonth() === Number(monthText) - 1 && date.getUTCDate() === Number(dayText)
            ? `${yearText}-${monthText.padStart(2, '0')}-${dayText.padStart(2, '0')}`
            : '';
        }
        match = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
        if (!match) return '';
        const [, dayText, monthText, yearText] = match;
        const day = Number(dayText);
        const month = Number(monthText);
        const year = Number(yearText);
        const date = new Date(Date.UTC(year, month - 1, day));
        return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
          ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
          : '';
      };

      const importedRows = [];
      const rowErrors = [];
      sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const record = Object.fromEntries(fields.map(([field]) => {
          const column = columnsByField.get(field);
          return [field, column ? cellValue(row.getCell(column)) : ''];
        }));
        if (Object.values(record).every(value => value === '')) return;
        record.transaction_date = parseDate(record.transaction_date);
        record.sales_type = record.sales_type.toLowerCase();
        record.uom = record.uom.toUpperCase();
        record.quantity = Number(record.quantity);
        record.rate = Number(record.rate);
        record.gst_percentage = record.gst_percentage === '' ? 0 : Number(record.gst_percentage);
        const errors = [];
        if (!record.transaction_date) errors.push('valid Date is required');
        if (!record.invoice_no) errors.push('Invoice No is required');
        if (!record.customer_name) errors.push('Party Name is required');
        if (!['supply', 'service'].includes(record.sales_type)) errors.push('Sales Type must be Supply or Service');
        if (!record.particular) errors.push('Particular is required');
        if (!Number.isFinite(record.quantity) || record.quantity <= 0) errors.push('Qty must be greater than zero');
        if (!uomsBySalesType[record.sales_type]?.includes(record.uom)) {
          errors.push(`UOM must be valid for ${record.sales_type || 'the selected sales type'}`);
        }
        if (!Number.isFinite(record.rate) || record.rate < 0) errors.push('Rate must be zero or greater');
        if (!Number.isFinite(record.gst_percentage) || record.gst_percentage < 0 || record.gst_percentage > 100) errors.push('GST % must be between 0 and 100');
        if (errors.length) rowErrors.push(`Row ${rowNumber}: ${errors.join('; ')}`);
        else importedRows.push({ ...record, _row: rowNumber });
      });
      if (rowErrors.length) throw new Error(rowErrors.slice(0, 8).join(' | '));
      if (!importedRows.length) throw new Error('No sales lines found in the spreadsheet');
      if (importedRows.length > 500) throw new Error('A maximum of 500 sales lines can be imported at once');

      const invoices = new Map();
      importedRows.forEach(line => {
        const key = [line.transaction_date, line.invoice_no.toLowerCase(), line.customer_name.toLowerCase(), line.sales_type].join('|');
        if (!invoices.has(key)) invoices.set(key, { ...line, items: [] });
        invoices.get(key).items.push({
          particular: line.particular,
          quantity: line.quantity,
          uom: line.uom,
          rate: line.rate,
          gst_percentage: line.gst_percentage
        });
      });

      const user = JSON.parse(sessionStorage.getItem('user') || '{}');
      let importedInvoices = 0;
      const failedInvoices = [];
      for (const invoiceGroup of invoices.values()) {
        try {
          await axios.post(`${API_BASE_URL}/finance/create-sales-invoice`, {
            transaction_date: invoiceGroup.transaction_date,
            invoice_no: invoiceGroup.invoice_no,
            customer_name: invoiceGroup.customer_name,
            sales_type: invoiceGroup.sales_type,
            finance_year_id: selectedYear,
            created_by: user.id || user.user_id || 1,
            items: invoiceGroup.items.map(item => ({
              ...item,
              supply: invoiceGroup.sales_type === 'supply',
              service: invoiceGroup.sales_type === 'service'
            }))
          });
          importedInvoices += 1;
        } catch (error) {
          failedInvoices.push(`${invoiceGroup.invoice_no}: ${error.response?.data?.message || 'save failed'}`);
        }
      }
      if (importedInvoices) await fetchSales(selectedYear);
      if (failedInvoices.length) throw new Error(`Imported ${importedInvoices} invoice(s); failed: ${failedInvoices.slice(0, 5).join(' | ')}`);
      toast.success(`${importedInvoices} invoice(s), ${importedRows.length} line(s) imported`);
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || 'Failed to import sales Excel file', { autoClose: 10000 });
    } finally {
      setImporting(false);
    }
  };

  const invoiceTotal = items.reduce((sum, item) => sum + amountsFor(item).total, 0);

  return (
    <main className="min-h-screen bg-gray-50 p-4 md:p-6">
      <div className="mx-auto max-w-screen-2xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-300 pb-4">
          <div><h1 className="text-2xl font-semibold text-gray-900">Sales Register</h1><p className="mt-1 text-sm text-gray-600">Create invoices with one or more particulars</p></div>
          <div className="flex flex-wrap items-center gap-3">
            <RegisterViewSwitch value={viewMode} onChange={setViewMode} />
            {viewMode === 'table' && <>
              <label className="flex items-center gap-2 rounded border border-gray-300 bg-white px-3 py-2 text-sm"><Calendar size={16} /><select aria-label="Financial year" className="bg-transparent" value={selectedYear} onChange={event => setSelectedYear(event.target.value)}><option value="">Select Financial Year</option>{financialYears.map(year => <option key={year.id} value={year.id}>{year.start_year} - {year.end_year}</option>)}</select></label>
              <button type="button" onClick={downloadImportTemplate} className="inline-flex items-center gap-2 rounded border border-gray-300 bg-white px-3 py-2 text-sm hover:bg-gray-100"><Download size={16} /> Import Template</button>
              <input ref={importFileRef} type="file" accept=".xlsx" className="hidden" onChange={handleExcelImport} />
              <button type="button" disabled={importing || !selectedYear} onClick={() => importFileRef.current?.click()} className="inline-flex items-center gap-2 rounded bg-teal-700 px-3 py-2 text-sm text-white hover:bg-teal-800 disabled:opacity-50">{importing ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}{importing ? 'Importing...' : 'Import Excel'}</button>
              <button type="button" onClick={() => syncBankStatements()} disabled={!selectedYear || syncing} className="inline-flex items-center gap-2 rounded border border-gray-300 bg-white px-3 py-2 text-sm hover:bg-gray-100 disabled:opacity-50"><RefreshCw size={16} className={syncing ? 'animate-spin' : ''} />{syncing ? 'Syncing...' : 'Sync Bank Data'}</button>
            </>}
          </div>
        </header>

        {viewMode === 'dashboard' ? <RegisterDashboardPage dashboard="sales" embedded financialYearId={selectedYear} /> : <>
          <form onSubmit={saveInvoice} className="space-y-4">
            <div className="overflow-x-auto border border-gray-300 bg-white"><table className="w-full min-w-[1450px] border-collapse text-sm">
              <thead><tr className="text-center font-semibold text-gray-900">{columns.map(header => <th key={header} className="border border-gray-400 px-3 py-2">{header}</th>)}<th className="border border-gray-400 px-3 py-2">ACTION</th></tr></thead>
              <tbody>{items.map((item, index) => {
                const amounts = amountsFor(item);
                return <tr key={index} className="border-b border-gray-200">
                  {index === 0 && <>
                    <td rowSpan={items.length} className="border border-gray-300 p-2 align-top"><input required aria-label="Invoice date" type="date" className={cellInput} value={invoice.transaction_date} onChange={event => setInvoice(current => ({ ...current, transaction_date: event.target.value }))} /></td>
                    <td rowSpan={items.length} className="border border-gray-300 p-2 align-top"><input required aria-label="Invoice number" className={cellInput} value={invoice.invoice_no} onChange={event => setInvoice(current => ({ ...current, invoice_no: event.target.value }))} /></td>
                    <td rowSpan={items.length} className="border border-gray-300 p-2 align-top"><input required aria-label="Party name" className={cellInput} value={invoice.customer_name} onChange={event => setInvoice(current => ({ ...current, customer_name: event.target.value }))} /></td>
                    <td rowSpan={items.length} className="border border-gray-300 p-2 align-top"><select required aria-label="Sales type" className={cellInput} value={invoice.sales_type} onChange={event => setSalesType(event.target.value)}><option value="">Select type</option><option value="supply">Supply</option><option value="service">Service</option></select></td>
                  </>}
                  <td className="border border-gray-300 p-2"><input required aria-label={`Particular ${index + 1}`} className={cellInput} value={item.particular} onChange={event => updateItem(index, 'particular', event.target.value)} /></td>
                  <td className="border border-gray-300 p-2"><input required aria-label={`Quantity ${index + 1}`} type="number" min="0.001" step="0.001" className={cellInput} value={item.quantity} onChange={event => updateItem(index, 'quantity', event.target.value)} /></td>
                  <td className="border border-gray-300 p-2"><select required disabled={!invoice.sales_type} aria-label={`UOM ${index + 1}`} className={cellInput} value={item.uom} onChange={event => updateItem(index, 'uom', event.target.value)}><option value="">Select UOM</option>{(uomsBySalesType[invoice.sales_type] || []).map(uom => <option key={uom} value={uom}>{uom}</option>)}</select></td>
                  <td className="border border-gray-300 p-2"><input required aria-label={`Rate ${index + 1}`} type="number" min="0" step="0.01" className={cellInput} value={item.rate} onChange={event => updateItem(index, 'rate', event.target.value)} /></td>
                  <td className="border border-gray-300 bg-gray-50 p-2 text-right">{money(amounts.saleAmount)}</td>
                  <td className="border border-gray-300 p-2"><input aria-label={`GST percentage ${index + 1}`} type="number" min="0" max="100" step="0.01" className={cellInput} value={item.gst_percentage} onChange={event => updateItem(index, 'gst_percentage', event.target.value)} /><div className="mt-1 text-right text-xs text-gray-500">₹{money(amounts.gstAmount)}</div></td>
                  <td className="border border-gray-300 bg-gray-50 p-2 text-right font-semibold">{money(amounts.total)}</td>
                  <td className="border border-gray-300 p-2 text-center"><button type="button" disabled={items.length === 1} onClick={() => setItems(current => current.filter((_, itemIndex) => itemIndex !== index))} className="rounded border border-gray-300 p-2 text-red-700 hover:bg-red-50 disabled:opacity-40" title="Remove particular"><Trash2 size={16} /></button></td>
                </tr>;
              })}</tbody>
              <tfoot><tr className="bg-gray-50 font-semibold"><td colSpan="10" className="border border-gray-300 px-3 py-2 text-right">Invoice Total</td><td className="border border-gray-300 px-3 py-2 text-right">{money(invoiceTotal)}</td><td className="border border-gray-300"></td></tr></tfoot>
            </table></div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={() => setItems(current => [...current, createItem()])} className="inline-flex items-center gap-2 rounded border border-gray-300 bg-white px-3 py-2 text-sm hover:bg-gray-100"><Plus size={16} /> Add Particular</button>
              <button type="submit" disabled={saving || !selectedYear} className="inline-flex items-center gap-2 rounded bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"><Save size={16} />{saving ? 'Saving Invoice...' : 'Save Invoice'}</button>
            </div>
          </form>

          <section className="overflow-x-auto border border-gray-300 bg-white">
            <div className="flex items-center justify-between border-b border-gray-300 px-4 py-3"><h2 className="font-semibold text-gray-900">Saved Sales Lines</h2><span className="text-sm text-gray-600">{sales.length} line(s)</span></div>
            <table className="w-full min-w-[1450px] border-collapse text-sm"><thead><tr className="text-center font-semibold text-gray-900">{columns.map(header => <th key={header} className="border border-gray-400 px-3 py-2">{header}</th>)}</tr></thead>
              <tbody>{loading ? <tr><td colSpan="11" className="px-4 py-8 text-center text-gray-500">Loading sales...</td></tr> : sales.length === 0 ? <tr><td colSpan="11" className="px-4 py-8 text-center text-gray-500">No sales lines found for this financial year.</td></tr> : sales.map(line => <tr key={line.id} className="border-b border-gray-200">
                <td className="border border-gray-300 px-3 py-2">{String(line.transaction_date || '').slice(0, 10)}</td><td className="border border-gray-300 px-3 py-2">{line.invoice_no}</td><td className="border border-gray-300 px-3 py-2">{line.customer_name}</td><td className="border border-gray-300 px-3 py-2">{Number(line.supply) ? 'Supply' : Number(line.service) ? 'Service' : '-'}</td><td className="border border-gray-300 px-3 py-2">{line.invoice_description || '-'}</td><td className="border border-gray-300 px-3 py-2 text-right">{Number(line.quantity || 0)}</td><td className="border border-gray-300 px-3 py-2">{line.uom || '-'}</td><td className="border border-gray-300 px-3 py-2 text-right">{money(line.rate)}</td><td className="border border-gray-300 px-3 py-2 text-right">{money(line.sale_amount ?? Number(line.rate || 0) * Number(line.quantity || 0))}</td><td className="border border-gray-300 px-3 py-2 text-right"><div>{Number(line.gst_percentage || 0)}%</div><div className="text-xs text-gray-500">₹{money(line.gst)}</div></td><td className="border border-gray-300 px-3 py-2 text-right">{money(line.total_value)}</td>
              </tr>)}</tbody>
            </table>
          </section>
        </>}
      </div>
    </main>
  );
};

export default SalesRegisterGrid;
