const appData = { parties: [], products: [], invoices: [], payments: [], paymentSummary: { invoices: [], totals: { invoiceTotal: 0, paidAmount: 0, balance: 0 } } };
let currentView = 'invoice';
let editingRecordId = null;

const deployedApiBaseUrl = 'https://invocesoftware.onrender.com';

function getApiBaseUrl() {
    const saved = localStorage.getItem('invoiceApiBaseUrl');
    if (saved) return saved.replace(/\/$/, '');
    if (window.location.hostname === 'localhost') return window.location.origin;
    if (window.location.hostname.endsWith('github.io') || window.location.protocol === 'file:') return deployedApiBaseUrl;
    return '';
}

function apiFetch(path, options = {}) {
    const key = localStorage.getItem('invoiceApiKey');
    const headers = { ...(options.headers || {}) };
    if (key) headers.Authorization = `Bearer ${key}`;
    if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    const baseUrl = getApiBaseUrl();
    const requestUrl = baseUrl ? `${baseUrl}${path}` : path;
    return fetch(requestUrl, { ...options, headers }).then(async response => {
        if (response.status === 401) showAccessKeyDialog();
        if (!response.ok) {
            const result = await response.json().catch(() => ({}));
            throw new Error(`${path}: ${result.error || `Request failed (${response.status})`}`);
        }
        return response.status === 204 ? null : response.json();
    });
}

function showAccessKeyDialog() {
    document.getElementById('accessKeyDialog').hidden = false;
    const apiBaseInput = document.getElementById('apiBaseInput');
    const apiBaseLabel = document.getElementById('apiBaseLabel');
    if (apiBaseInput) {
        apiBaseInput.value = getApiBaseUrl() || (window.location.hostname === 'localhost' ? window.location.origin : '');
        if (window.location.hostname.endsWith('github.io') || window.location.protocol === 'file:') {
            apiBaseInput.style.display = 'none';
            if (apiBaseLabel) apiBaseLabel.style.display = 'none';
        }
    }
    document.getElementById(apiBaseInput && !apiBaseInput.value ? 'apiBaseInput' : 'accessKeyInput').focus();
}

async function initializeWorkspace() {
    document.querySelectorAll('.nav-btn[data-view]').forEach(button => button.addEventListener('click', () => switchView(button.dataset.view)));
    document.getElementById('accessKeyBtn').addEventListener('click', showAccessKeyDialog);
    document.getElementById('cancelAccessKey').addEventListener('click', () => {
        document.getElementById('accessKeyDialog').hidden = true;
    });
    document.getElementById('accessKeyForm').addEventListener('submit', async event => {
        event.preventDefault();
        const apiBaseInput = document.getElementById('apiBaseInput');
        const apiBaseUrl = apiBaseInput ? apiBaseInput.value.trim().replace(/\/$/, '') : '';
        if (apiBaseUrl) localStorage.setItem('invoiceApiBaseUrl', apiBaseUrl);
        localStorage.setItem('invoiceApiKey', document.getElementById('accessKeyInput').value.trim());
        try {
            await refreshData();
            autoGenerateInvoiceNumber();
            document.getElementById('accessKeyDialog').hidden = true;
            document.getElementById('accessKeyInput').value = '';
        } catch (error) {
            if (error.message.includes('401') || error.message.includes('Enter a valid app access key')) {
                localStorage.removeItem('invoiceApiKey');
            }
            alert(error.message);
        }
    });
    document.getElementById('dashboardView').addEventListener('click', handleDashboardClick);
    document.getElementById('dashboardView').addEventListener('submit', handleDashboardSubmit);
    document.getElementById('dashboardView').addEventListener('change', handleDashboardChange);
    document.getElementById('dashboardView').addEventListener('input', event => {
        if (event.target.matches('[data-filter]')) {
            const query = event.target.value.trim().toLowerCase();
            document.querySelectorAll('.data-table tbody tr').forEach(row => {
                row.hidden = query !== '' && !row.textContent.toLowerCase().includes(query);
            });
        }
    });
    document.getElementById('partyName').addEventListener('input', showPartySuggestions);
    document.getElementById('partyName').addEventListener('focus', showPartySuggestions);
    document.addEventListener('click', event => {
        if (!event.target.closest('.autocomplete-wrap')) hideSuggestions(document.getElementById('partySuggestions'));
    });
    document.getElementById('partySuggestions').addEventListener('click', event => {
        const button = event.target.closest('[data-party-id]');
        if (button) selectParty(button.dataset.partyId);
    });
    const apiBaseInput = document.getElementById('apiBaseInput');
    if (apiBaseInput) apiBaseInput.value = getApiBaseUrl() || (window.location.hostname === 'localhost' ? window.location.origin : '');
    if (!localStorage.getItem('invoiceApiKey') || (!getApiBaseUrl() && window.location.hostname !== 'localhost')) showAccessKeyDialog();
    else {
        try { await refreshData(); }
        catch (error) { showConnection(false, error.message); showAccessKeyDialog(); }
    }
}

async function refreshData() {
    const [parties, products, invoices, payments, paymentSummary] = await Promise.all([
        apiFetch('/api/parties'), apiFetch('/api/products'), apiFetch('/api/invoices'), apiFetch('/api/payments'), apiFetch('/api/payment-summary')
    ]);
    appData.parties = parties;
    appData.products = products;
    appData.invoices = invoices;
    appData.payments = payments;
    appData.paymentSummary = paymentSummary;
    await migrateLocalInvoices();
    [appData.parties, appData.products, appData.invoices, appData.payments, appData.paymentSummary] = await Promise.all([
        apiFetch('/api/parties'), apiFetch('/api/products'), apiFetch('/api/invoices'), apiFetch('/api/payments'), apiFetch('/api/payment-summary')
    ]);
    updateBadges();
    showConnection(true, 'Neon database connected');
}

async function fetchInvoices() { appData.invoices = await apiFetch('/api/invoices'); updateBadges(); }

async function migrateLocalInvoices() {
    if (localStorage.getItem('invoicesMigratedToCloud') === '1') return;
    let localInvoices = [];
    try { localInvoices = JSON.parse(localStorage.getItem('invoices') || '[]'); } catch (_) { localInvoices = []; }
    localInvoices = Array.isArray(localInvoices) ? localInvoices.filter(invoice => invoice && typeof invoice === 'object' && invoice.number) : [];
    if (localInvoices.length) {
        await apiFetch('/api/invoices/import', { method: 'POST', body: JSON.stringify({ invoices: localInvoices }) });
        localStorage.setItem('invoicesMigratedToCloud', '1');
        await fetchInvoices();
    } else {
        localStorage.setItem('invoicesMigratedToCloud', '1');
    }
}

function showConnection(connected, label) {
    const dot = document.getElementById('connectionDot');
    dot.classList.toggle('connected', connected);
    document.getElementById('connectionLabel').textContent = label;
}
function updateBadges() {
    document.getElementById('invoiceCountBadge').textContent = appData.invoices.length;
    document.getElementById('partyCountBadge').textContent = appData.parties.length;
    document.getElementById('productCountBadge').textContent = appData.products.length;
}
function switchView(view) {
    currentView = view;
    document.querySelectorAll('.nav-btn[data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === view));
    const invoiceView = document.getElementById('invoiceView');
    const dashboard = document.getElementById('dashboardView');
    const heading = document.getElementById('viewHeading');
    invoiceView.hidden = view !== 'invoice';
    dashboard.hidden = view === 'invoice';
    heading.hidden = false;
    const titles = { invoice: 'New invoice', invoices: 'Invoice history', payments: 'Payments', parties: 'Parties', products: 'Products' };
    heading.querySelector('h1').textContent = titles[view] || 'Dashboard';
    heading.querySelector('.eyebrow').textContent = view === 'invoice' ? 'WORKSPACE' : 'DASHBOARD';
    heading.querySelector('.top-bar').hidden = view !== 'invoice';
    if (view !== 'invoice') renderDashboard();
}
function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function renderDashboard() {
    const root = document.getElementById('dashboardView');
    if (currentView === 'invoices') root.innerHTML = renderInvoices();
    else if (currentView === 'payments') root.innerHTML = renderPayments();
    else if (currentView === 'parties') root.innerHTML = renderParties();
    else if (currentView === 'products') root.innerHTML = renderProducts();
}
function renderInvoices() {
    const rows = appData.invoices.map(invoice => `<tr>
        <td><strong>${escapeHtml(invoice.number)}</strong><small>${escapeHtml(invoice.date || '—')}</small></td>
        <td>${escapeHtml(invoice.party?.name || invoice.partyName || 'Walk-in customer')}<small>${escapeHtml(invoice.party?.phone || '')}</small></td>
        <td>${(invoice.items || invoice.products || []).length} items</td>
        <td class="money">₹${Number(invoice.totals?.grandTotal ?? invoice.grandTotal ?? 0).toFixed(2)}</td>
        <td><button class="table-action" data-action="load-invoice" data-number="${escapeHtml(invoice.number)}">Open invoice</button></td>
    </tr>`).join('');
    return `<div class="dashboard-toolbar"><div><p>All invoices stored in your Neon database. Import records from the old browser-based app if needed.</p></div><div class="toolbar-actions"><button class="btn btn-secondary" data-action="import-invoices">Import JSON file</button><button class="btn btn-secondary" data-action="paste-invoices">Paste invoice JSON</button><button class="btn btn-primary" data-action="new-invoice">＋ New invoice</button></div></div>
        <input id="invoiceImportFile" type="file" accept="application/json,.json" hidden>
        <div class="data-card"><div class="card-header"><h2>Invoices <span>${appData.invoices.length}</span></h2><input class="search-input" data-filter="invoices" placeholder="Search invoice or party"></div>
        <div class="table-scroll"><table class="data-table"><thead><tr><th>INVOICE</th><th>PARTY</th><th>ITEMS</th><th>AMOUNT</th><th></th></tr></thead><tbody>${rows || emptyRow(5, 'No invoices yet. Save an invoice to see it here.')}</tbody></table></div></div>`;
}
function renderPayments() {
    const totals = appData.paymentSummary.totals;
    const invoiceRows = appData.paymentSummary.invoices.map(row => {
        const statusClass = row.status === 'Paid' ? 'paid' : row.status === 'Partial' ? 'partial' : 'unpaid';
        return `<tr><td><strong>${escapeHtml(row.invoiceNumber)}</strong><small>${escapeHtml(row.invoiceDate || '—')} · ${escapeHtml(row.partyName || 'Walk-in customer')}</small></td><td class="money">₹${row.invoiceTotal.toFixed(2)}</td><td class="money">₹${row.paidAmount.toFixed(2)}</td><td class="money">₹${row.balance.toFixed(2)}</td><td><span class="status-chip ${statusClass}">${row.status}</span></td><td><button class="table-action" data-action="record-payment" data-number="${escapeHtml(row.invoiceNumber)}" ${row.balance <= 0 ? 'disabled' : ''}>Add payment</button><button class="table-action mark-paid-action" data-action="mark-paid" data-number="${escapeHtml(row.invoiceNumber)}" ${row.balance <= 0 ? 'disabled' : ''}>Mark paid</button></td></tr>`;
    }).join('');
    const paymentRows = appData.payments.map(row => `<tr><td><strong>${escapeHtml(row.invoiceNumber)}</strong><small>${escapeHtml(row.partyName || '')}</small></td><td>${escapeHtml(row.paymentDate || '—')}</td><td>${escapeHtml(row.paymentMethod || 'Cash')}<small>${escapeHtml(row.reference || '')}</small></td><td class="money">₹${Number(row.amount).toFixed(2)}</td><td><button class="table-action danger" data-action="delete-payment" data-id="${row.id}">Delete</button></td></tr>`).join('');
    return `<div class="dashboard-toolbar"><p>Track invoice payments and outstanding balances.</p><button class="btn btn-primary" data-action="record-payment">＋ Record payment</button></div>
        <div class="payment-summary"><div class="summary-metric"><span>Invoice value</span><strong>₹${totals.invoiceTotal.toFixed(2)}</strong></div><div class="summary-metric"><span>Paid</span><strong>₹${totals.paidAmount.toFixed(2)}</strong></div><div class="summary-metric outstanding"><span>Outstanding</span><strong>₹${totals.balance.toFixed(2)}</strong></div></div>
        <div id="paymentFormHost"></div>
        <div class="payment-grid"><div class="data-card"><div class="card-header"><h2>Invoice balances <span>${appData.paymentSummary.invoices.length}</span></h2><input class="search-input" data-filter="payment-invoices" placeholder="Search invoice or party"></div><div class="table-scroll"><table class="data-table"><thead><tr><th>INVOICE</th><th>TOTAL</th><th>PAID</th><th>BALANCE</th><th>STATUS</th><th></th></tr></thead><tbody>${invoiceRows || emptyRow(6, 'No invoices found.')}</tbody></table></div></div>
        <div class="data-card"><div class="card-header"><h2>Payment history <span>${appData.payments.length}</span></h2><input class="search-input" data-filter="payments" placeholder="Search payments"></div><div class="table-scroll"><table class="data-table"><thead><tr><th>INVOICE</th><th>DATE</th><th>METHOD</th><th>AMOUNT</th><th></th></tr></thead><tbody>${paymentRows || emptyRow(5, 'No payments recorded yet.')}</tbody></table></div></div></div>`;
}
function renderParties() {
    const rows = appData.parties.map(party => {
        const invoiceCount = appData.invoices.filter(invoice => String(invoice.party?.name || invoice.partyName || '').toLowerCase() === party.name.toLowerCase()).length;
        return `<tr><td><strong>${escapeHtml(party.name)}</strong><small>${escapeHtml(party.phone || 'No phone')} · ${invoiceCount} invoice${invoiceCount === 1 ? '' : 's'}</small></td><td>${escapeHtml(party.address || '—')}</td><td>${escapeHtml(party.gst || '—')}</td><td><button class="table-action" data-action="party-invoices" data-name="${escapeHtml(party.name)}">Invoices</button><button class="table-action" data-action="edit-party" data-id="${party.id}">Edit</button><button class="table-action danger" data-action="delete-party" data-id="${party.id}">Delete</button></td></tr>`;
    }).join('');
    return `<div class="dashboard-toolbar"><p>Party details are reusable when creating invoices. Updating a party does not alter saved invoice snapshots.</p><button class="btn btn-primary" data-action="add-party">＋ Add party</button></div>
        <div class="data-card"><div class="card-header"><h2>Party directory <span>${appData.parties.length}</span></h2><input class="search-input" data-filter="parties" placeholder="Search parties"></div>
        <div id="recordFormHost"></div><div class="table-scroll"><table class="data-table"><thead><tr><th>PARTY</th><th>ADDRESS</th><th>DL / GST NO.</th><th></th></tr></thead><tbody>${rows || emptyRow(4, 'No parties saved yet.')}</tbody></table></div></div>`;
}
function renderProducts() {
    const rows = appData.products.map(product => `<tr><td><strong>${escapeHtml(product.name)}</strong><small>HSN ${escapeHtml(product.hsnCode || '—')} · ${escapeHtml(product.size || 'No size')}</small></td><td>₹${Number(product.mrp || 0).toFixed(2)}</td><td>₹${Number(product.rate || 0).toFixed(2)}</td><td>${Number(product.sgst || 0)}% / ${Number(product.cgst || 0)}%</td><td><button class="table-action" data-action="edit-product" data-id="${product.id}">Edit</button><button class="table-action danger" data-action="delete-product" data-id="${product.id}">Delete</button></td></tr>`).join('');
    return `<div class="dashboard-toolbar"><p>Product details are suggested as you type and saved to the catalog from invoices.</p><button class="btn btn-primary" data-action="add-product">＋ Add product</button></div>
        <div class="data-card"><div class="card-header"><h2>Product catalog <span>${appData.products.length}</span></h2><input class="search-input" data-filter="products" placeholder="Search products"></div>
        <div id="recordFormHost"></div><div class="table-scroll"><table class="data-table"><thead><tr><th>PRODUCT</th><th>MRP</th><th>RATE</th><th>SGST / CGST</th><th></th></tr></thead><tbody>${rows || emptyRow(5, 'No products saved yet.')}</tbody></table></div></div>`;
}
function emptyRow(span, message) { return `<tr><td class="empty-cell" colspan="${span}">${escapeHtml(message)}</td></tr>`; }

function handleDashboardClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action, id, number } = button.dataset;
    if (action === 'new-invoice') { resetInvoice(); switchView('invoice'); }
    if (action === 'record-payment') showPaymentForm(button.dataset.number);
    if (action === 'delete-payment') deletePayment(button.dataset.id);
    if (action === 'mark-paid') markInvoicePaid(button.dataset.number);
    if (action === 'import-invoices') document.getElementById('invoiceImportFile').click();
    if (action === 'paste-invoices') showPasteImportDialog();
    if (action === 'load-invoice') { switchView('invoice'); loadInvoice(number); }
    if (action === 'party-invoices') {
        switchView('invoices');
        const filter = document.querySelector('[data-filter="invoices"]');
        filter.value = button.dataset.name;
        filter.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (action === 'add-party' || action === 'edit-party') showRecordForm('party', id);
    if (action === 'add-product' || action === 'edit-product') showRecordForm('product', id);
    if (action === 'delete-party') deleteRecord('parties', id, 'party');
    if (action === 'delete-product') deleteRecord('products', id, 'product');
}
async function importInvoiceArray(invoices) {
    if (!Array.isArray(invoices) || invoices.length === 0) throw new Error('The invoice JSON must contain a non-empty array.');
    const result = await apiFetch('/api/invoices/import', { method: 'POST', body: JSON.stringify({ invoices }) });
    await refreshDirectory();
    renderDashboard();
    alert(`Imported ${result.imported} invoice(s), including their party and product details.`);
}
function showPasteImportDialog() {
    const existing = document.getElementById('pasteImportDialog');
    if (existing) existing.remove();
    const dialog = document.createElement('div');
    dialog.id = 'pasteImportDialog';
    dialog.className = 'dialog-backdrop';
    dialog.innerHTML = `<form class="dialog-card paste-import-card"><span class="eyebrow">LEGACY DATA</span><h2>Paste invoice JSON</h2><p>Paste the complete array copied from the old browser app.</p><textarea id="invoiceJsonPaste" class="invoice-json-paste" required></textarea><div class="dialog-actions"><button type="button" class="btn btn-secondary" data-close-paste>Cancel</button><button type="submit" class="btn btn-primary">Import invoices</button></div></form>`;
    document.body.appendChild(dialog);
    dialog.querySelector('[data-close-paste]').addEventListener('click', () => dialog.remove());
    dialog.querySelector('form').addEventListener('submit', async event => {
        event.preventDefault();
        try {
            const parsed = JSON.parse(document.getElementById('invoiceJsonPaste').value);
            await importInvoiceArray(Array.isArray(parsed) ? parsed : parsed.invoices);
            dialog.remove();
        } catch (error) {
            alert(`Could not import invoices: ${error.message}`);
        }
    });
    document.getElementById('invoiceJsonPaste').focus();
}
async function handleDashboardChange(event) {
    if (event.target.id !== 'invoiceImportFile' || !event.target.files?.[0]) return;
    try {
        const parsed = JSON.parse(await event.target.files[0].text());
        await importInvoiceArray(Array.isArray(parsed) ? parsed : parsed.invoices);
    } catch (error) {
        alert(`Could not import invoices: ${error.message}`);
    } finally {
        event.target.value = '';
    }
}
function showRecordForm(type, id) {
    editingRecordId = id || null;
    const record = type === 'party' ? appData.parties.find(item => String(item.id) === String(id)) : appData.products.find(item => String(item.id) === String(id));
    const host = document.getElementById('recordFormHost');
    const isParty = type === 'party';
    const fields = isParty ? [
        ['name', 'Party name', 'text'], ['phone', 'Phone number', 'tel'], ['address', 'Address', 'text'], ['gst', 'DL / GST number', 'text']
    ] : [
        ['name', 'Product name', 'text'], ['hsnCode', 'HSN code', 'text'], ['size', 'Size / variant', 'text'],
        ['mrp', 'MRP', 'number'], ['rate', 'Rate', 'number'], ['discount', 'Discount %', 'number'], ['discount2', 'Extra discount %', 'number'], ['sgst', 'SGST %', 'number'], ['cgst', 'CGST %', 'number']
    ];
    host.innerHTML = `<form class="record-form" data-record-type="${type}"><div class="record-form-heading"><h3>${record ? 'Edit' : 'Add'} ${isParty ? 'party' : 'product'}</h3><button type="button" class="icon-button" data-action="close-form" aria-label="Close">×</button></div>
        <div class="record-fields">${fields.map(([key, label, inputType]) => `<label>${label}<input name="${key}" type="${inputType}" ${inputType === 'number' ? 'min="0" step="0.01"' : ''} value="${escapeHtml(record?.[key] ?? (['sgst','cgst'].includes(key) ? 2.5 : ''))}" ${key === 'name' ? 'required' : ''}></label>`).join('')}</div>
        <div class="record-form-actions"><button type="button" class="btn btn-secondary" data-action="close-form">Cancel</button><button class="btn btn-primary" type="submit">Save ${isParty ? 'party' : 'product'}</button></div></form>`;
    host.querySelector('[data-action="close-form"]').addEventListener('click', closeRecordForm);
    host.querySelectorAll('[data-action="close-form"]')[1]?.addEventListener('click', closeRecordForm);
    host.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function closeRecordForm() { const host = document.getElementById('recordFormHost'); if (host) host.innerHTML = ''; editingRecordId = null; }
async function handleDashboardSubmit(event) {
    const paymentForm = event.target.closest('.payment-form');
    if (paymentForm) {
        event.preventDefault();
        const body = Object.fromEntries(new FormData(paymentForm).entries());
        try {
            await apiFetch('/api/payments', { method: 'POST', body: JSON.stringify(body) });
            await refreshDirectory();
            renderDashboard();
        } catch (error) { alert(error.message); }
        return;
    }
    const form = event.target.closest('.record-form');
    if (!form) return;
    event.preventDefault();
    const type = form.dataset.recordType;
    const body = Object.fromEntries(new FormData(form).entries());
    try {
        await apiFetch(`/api/${type === 'party' ? 'parties' : 'products'}${editingRecordId ? `/${editingRecordId}` : ''}`, {
            method: editingRecordId ? 'PUT' : 'POST', body: JSON.stringify(body)
        });
        await refreshDirectory();
        renderDashboard();
    } catch (error) { alert(error.message); }
}
function showPaymentForm(preselectedNumber) {
    const host = document.getElementById('paymentFormHost');
    if (!host) return;
    const options = appData.paymentSummary.invoices
        .filter(row => row.balance > 0)
        .map(row => `<option value="${escapeHtml(row.invoiceNumber)}" ${row.invoiceNumber === preselectedNumber ? 'selected' : ''}>${escapeHtml(row.invoiceNumber)} - ${escapeHtml(row.partyName || 'Walk-in customer')} - Balance ₹${row.balance.toFixed(2)}</option>`).join('');
    host.innerHTML = `<form class="record-form payment-form"><div class="record-form-heading"><h3>Record payment</h3><button type="button" class="icon-button" data-close-payment aria-label="Close">×</button></div>
        <div class="record-fields"><label>Invoice<select name="invoiceNumber" required ${options ? '' : 'disabled'}><option value="">Select invoice</option>${options}</select></label>
        <label>Amount<input name="amount" type="number" min="0.01" step="0.01" required></label>
        <label>Payment date<input name="paymentDate" type="date" value="${new Date().toISOString().slice(0,10)}" required></label>
        <label>Method<select name="paymentMethod"><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option><option>Card</option></select></label>
        <label>Reference<input name="reference" type="text" placeholder="UPI ID, cheque or transaction no."></label>
        <label>Notes<input name="notes" type="text" placeholder="Optional notes"></label></div>
        <div class="record-form-actions"><button type="button" class="btn btn-secondary" data-close-payment>Cancel</button><button class="btn btn-primary" type="submit" ${options ? '' : 'disabled'}>Save payment</button></div></form>`;
    host.querySelectorAll('[data-close-payment]').forEach(button => button.addEventListener('click', () => host.innerHTML = ''));
    host.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function markInvoicePaid(invoiceNumber) {
    if (!confirm(`Mark invoice ${invoiceNumber} as fully paid?`)) return;
    try {
        await apiFetch(`/api/invoices/${encodeURIComponent(invoiceNumber)}/mark-paid`, { method: 'POST' });
        await refreshDirectory();
        renderDashboard();
    } catch (error) { alert(error.message); }
}
async function deletePayment(id) {
    if (!confirm('Delete this payment? The invoice balance will be recalculated.')) return;
    try { await apiFetch(`/api/payments/${id}`, { method: 'DELETE' }); await refreshDirectory(); renderDashboard(); }
    catch (error) { alert(error.message); }
}
async function refreshDirectory() {
    [appData.parties, appData.products, appData.invoices, appData.payments, appData.paymentSummary] = await Promise.all([
        apiFetch('/api/parties'), apiFetch('/api/products'), apiFetch('/api/invoices'), apiFetch('/api/payments'), apiFetch('/api/payment-summary')
    ]);
    updateBadges();
}
async function deleteRecord(endpoint, id, label) {
    if (!confirm(`Delete this ${label}? Existing invoice copies will be kept.`)) return;
    try { await apiFetch(`/api/${endpoint}/${id}`, { method: 'DELETE' }); await refreshDirectory(); renderDashboard(); }
    catch (error) { alert(error.message); }
}

function showPartySuggestions() {
    const input = document.getElementById('partyName');
    const query = input.value.trim().toLowerCase();
    const matches = appData.parties.filter(party => !query || party.name.toLowerCase().includes(query)).slice(0, 8);
    const container = document.getElementById('partySuggestions');
    container.innerHTML = matches.map(party => `<button type="button" data-party-id="${party.id}"><strong>${escapeHtml(party.name)}</strong><small>${escapeHtml([party.phone, party.address].filter(Boolean).join(' · '))}</small></button>`).join('');
    container.classList.toggle('visible', matches.length > 0 && document.activeElement === input);
}
function selectParty(id) {
    const party = appData.parties.find(item => String(item.id) === String(id));
    if (!party) return;
    document.getElementById('partyName').value = party.name;
    document.getElementById('partyPhone').value = party.phone || '';
    document.getElementById('partyAddress').value = party.address || '';
    document.getElementById('partyGST').value = party.gst || '';
    hideSuggestions(document.getElementById('partySuggestions'));
}
function hideSuggestions(container) { if (container) container.classList.remove('visible'); }
function showProductSuggestions(input) {
    const query = input.value.trim().toLowerCase();
    const list = appData.products.filter(product => !query || product.name.toLowerCase().includes(query)).slice(0, 8);
    const container = input.parentElement.querySelector('.suggestions');
    container.innerHTML = list.map(product => `<button type="button" data-product-id="${product.id}"><strong>${escapeHtml(product.name)}</strong><small>₹${Number(product.rate || 0).toFixed(2)} · HSN ${escapeHtml(product.hsnCode || '—')} · ${escapeHtml(product.size || '')}</small></button>`).join('');
    container.classList.toggle('visible', list.length > 0 && document.activeElement === input);
}
function selectProduct(input, id) {
    const product = appData.products.find(item => String(item.id) === String(id));
    if (!product) return;
    const row = input.closest('tr');
    input.value = product.name;
    row.querySelector('.hsn-code').value = product.hsnCode || '';
    row.querySelector('.size').value = product.size || '';
    row.querySelector('.mrp').value = product.mrp || '';
    row.querySelector('.rate').value = product.rate || '';
    row.querySelector('.discount').value = product.discount || 0;
    row.querySelector('.discount2').value = product.discount2 || 0;
    row.querySelector('.sgst').value = product.sgst ?? 2.5;
    row.querySelector('.cgst').value = product.cgst ?? 2.5;
    autoResizeProductName(input);
    calculateTotals();
    hideSuggestions(input.parentElement.querySelector('.suggestions'));
}
