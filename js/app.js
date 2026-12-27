// Application State
let rowCount = 0;
let invoices = [];
let discountVisible = true;
let draggedRowId = null;
let noGstMode = false;
let editingInvoice = false;

// Per-row discount visibility state
const rowDiscountState = new Map();

// Initialize the application
document.addEventListener('DOMContentLoaded', function() {
    initializeDates();
    addRow(); // Add first row by default
    loadSettings();
    setupEventListeners();
    initializeWorkspace().then(autoGenerateInvoiceNumber).catch(error => showConnection(false, error.message));
});

// Set default dates
function initializeDates() {
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('invoiceDate').value = today;

    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + 30);
    document.getElementById('dueDate').value = dueDate.toISOString().split('T')[0];
}

// Setup event listeners
function setupEventListeners() {
    // Auto-calculate on any input change in the table
    document.getElementById('tableBody').addEventListener('input', function(e) {
        const cls = e.target.classList;
        if (cls.contains('product-name')) showProductSuggestions(e.target);
        if (cls.contains('quantity') || cls.contains('sgst') || cls.contains('cgst') || cls.contains('discount2')) {
            calculateTotals();
            return;
        }

        // Bi-directional calculation for MRP, Rate, Discount%
        if (cls.contains('mrp') || cls.contains('rate') || cls.contains('discount')) {
            const row = e.target.parentElement.parentElement;
            handleDiscountCalc(row, cls.contains('mrp') ? 'mrp' : cls.contains('rate') ? 'rate' : 'discount');
            calculateTotals();
        }
    });

    document.getElementById('tableBody').addEventListener('focusin', function(e) {
        if (e.target.classList.contains('product-name')) showProductSuggestions(e.target);
    });
    document.getElementById('tableBody').addEventListener('click', function(e) {
        const option = e.target.closest('[data-product-id]');
        if (option) selectProduct(option.closest('.product-field').querySelector('.product-name'), option.dataset.productId);
    });
    document.getElementById('tableBody').addEventListener('focusout', function(e) {
        if (e.target.classList.contains('product-name')) {
            window.setTimeout(() => {
                hideSuggestions(e.target.parentElement.querySelector('.suggestions'));
                persistProductFromRow(e.target.closest('tr'));
            }, 180);
        }
    });

    // HSN Code validation - only allow 8-10 digits
    document.getElementById('tableBody').addEventListener('keydown', function(e) {
        if (e.target.classList.contains('hsn-code')) {
            // Allow only digits, backspace, delete, tab, arrows
            const allowedKeys = ['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
            if (allowedKeys.includes(e.key)) return;
            if (e.ctrlKey || e.metaKey) return; // Allow copy/paste shortcuts
            if (!/^\d$/.test(e.key)) {
                e.preventDefault();
            }
        }
    });

    document.getElementById('tableBody').addEventListener('blur', function(e) {
        if (e.target.classList.contains('hsn-code')) {
            const value = e.target.value;
            if (value && !/^\d{8,10}$/.test(value)) {
                e.target.setCustomValidity('HSN code must be 8-10 digits');
            } else {
                e.target.setCustomValidity('');
            }
        }
    }, true);

    // Logo upload handling
    const logoBox = document.getElementById('logoBox');
    const logoInput = document.createElement('input');
    logoInput.type = 'file';
    logoInput.accept = 'image/*';
    logoInput.style.display = 'none';

    logoBox.addEventListener('click', function() {
        logoInput.click();
    });

    logoInput.addEventListener('change', function(e) {
        const file = e.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = function(event) {
                document.getElementById('logoBox').innerHTML = '';
                const img = document.createElement('img');
                img.src = event.target.result;
                img.style.width = '100%';
                img.style.height = '100%';
                img.style.objectFit = 'contain';
                img.style.borderRadius = '4px';
                document.getElementById('logoBox').appendChild(img);
            };
            reader.readAsDataURL(file);
        }
    });

    // Allow removing logo on double-click
    document.getElementById('logoBox').addEventListener('dblclick', function() {
        if (confirm('Remove logo?')) {
            document.getElementById('logoBox').innerHTML = 'LOGO';
        }
    });
}

// Toggle No-GST bill mode (hides GST invoice title, SGST/CGST, tax summary, GSTIN, DL/GST line)
function toggleNoGst() {
    noGstMode = !noGstMode;
    applyNoGstMode();
    localStorage.setItem('noGstMode', noGstMode ? '1' : '0');
    calculateTotals();
}

function applyNoGstMode() {
    const table = document.getElementById('invoiceTable');
    const btn = document.getElementById('noGstBtn');
    const title = document.querySelector('.invoice-title');
    const gstin = document.querySelector('.shop-gstin');
    const partyGstRow = document.getElementById('partyGSTRow');
    const sgstRow = document.getElementById('totalSGSTRow');
    const cgstRow = document.getElementById('totalCGSTRow');
    const taxSummary = document.getElementById('taxSummarySection');

    if (noGstMode) {
        table.classList.add('no-gst');
        btn.classList.add('active');
        btn.textContent = 'GST Bill';
        title.textContent = 'INVOICE';
        if (gstin) gstin.style.display = 'none';
        if (partyGstRow) partyGstRow.style.display = 'none';
        if (sgstRow) sgstRow.style.display = 'none';
        if (cgstRow) cgstRow.style.display = 'none';
        if (taxSummary) taxSummary.style.display = 'none';
    } else {
        table.classList.remove('no-gst');
        btn.classList.remove('active');
        btn.textContent = 'No GST Bill';
        title.textContent = 'GST INVOICE';
        if (gstin) gstin.style.display = '';
        if (partyGstRow) partyGstRow.style.display = '';
        if (sgstRow) sgstRow.style.display = '';
        if (cgstRow) cgstRow.style.display = '';
        if (taxSummary) taxSummary.style.display = '';
    }
}

// Toggle discount column visibility (global fallback)
function toggleDiscount() {
    discountVisible = !discountVisible;
    const table = document.getElementById('invoiceTable');
    const btn = document.getElementById('toggleDiscBtn');

    if (discountVisible) {
        table.classList.remove('hide-discount');
        btn.textContent = 'Hide Discount';
    } else {
        table.classList.add('hide-discount');
        btn.textContent = 'Show Discount';
    }
    // Total discount row always stays visible
    document.getElementById('discTotalRow').style.display = 'flex';
}

// Toggle discount columns for a specific row
function toggleRowDiscount(btn) {
    const row = btn.closest('tr');
    const rowId = row.dataset.rowId;
    const isHidden = row.classList.toggle('hide-row-discount');
    rowDiscountState.set(rowId, isHidden);
    btn.textContent = isHidden ? 'Show Disc' : 'Hide Disc';
    btn.title = isHidden ? 'Show discount columns for this row' : 'Hide discount columns for this row';
}

function setupRowDragHandlers(row) {
    row.setAttribute('draggable', 'true');

    row.addEventListener('dragstart', function (event) {
        draggedRowId = row.dataset.rowId;
        row.classList.add('dragging');
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', draggedRowId);
        }
    });

    row.addEventListener('dragover', function (event) {
        event.preventDefault();
        if (event.dataTransfer) {
            event.dataTransfer.dropEffect = 'move';
        }
        row.classList.add('drag-over');
    });

    row.addEventListener('dragleave', function () {
        row.classList.remove('drag-over');
    });

    row.addEventListener('drop', function (event) {
        event.preventDefault();
        row.classList.remove('drag-over');

        const draggedRow = document.querySelector(`#tableBody tr[data-row-id="${draggedRowId}"]`);
        if (!draggedRow || draggedRow === row) {
            draggedRowId = null;
            return;
        }

        const rows = Array.from(document.querySelectorAll('#tableBody tr'));
        const fromIndex = rows.indexOf(draggedRow);
        const toIndex = rows.indexOf(row);

        if (fromIndex < 0 || toIndex < 0) return;

        const tableBody = document.getElementById('tableBody');
        if (fromIndex < toIndex) {
            tableBody.insertBefore(draggedRow, row.nextSibling);
        } else {
            tableBody.insertBefore(draggedRow, row);
        }

        updateSlNumbers();
        calculateTotals();
        draggedRowId = null;
    });

    row.addEventListener('dragend', function () {
        document.querySelectorAll('#tableBody tr').forEach(tr => {
            tr.classList.remove('drag-over', 'dragging');
        });
        draggedRowId = null;
    });
}

// Add new row to the table
function addRow() {
    rowCount++;
    const tableBody = document.getElementById('tableBody');
    const row = document.createElement('tr');
    const rowId = 'row-' + Date.now() + '-' + rowCount;
    row.dataset.rowId = rowId;
    rowDiscountState.set(rowId, false);
    row.innerHTML = `
        <td><input type="text" value="${rowCount}" readonly></td>
        <td><div class="product-field"><textarea class="product-name" placeholder="Product Name" rows="1" oninput="autoResizeProductName(this)"></textarea><div class="suggestions"></div></div></td>
        <td><input type="text" class="hsn-code" placeholder="HSN" maxlength="10" pattern="[0-9]{8,10}" title="HSN code must be 8-10 digits"></td>
        <td><input type="text" class="size" placeholder="Size"></td>
        <td><input type="number" class="quantity" min="0" step="1" value="1"></td>
        <td><input type="number" class="mrp" min="0" step="0.01"></td>
        <td><input type="number" class="rate" min="0" step="0.01"></td>
        <td class="disc-cell"><input type="number" class="discount" min="0" max="100" step="0.01" value="0"></td>
        <td><input type="number" class="amount" readonly></td>
        <td class="disc2-cell"><input type="number" class="discount2" min="0" max="100" step="0.01" value="0"></td>
        <td class="sgst-cell"><input type="number" class="sgst" min="0" max="100" step="0.01" value="2.5"></td>
        <td class="cgst-cell"><input type="number" class="cgst" min="0" max="100" step="0.01" value="2.5"></td>
        <td><input type="number" class="row-total" readonly></td>
        <td class="action-cell">
            <button type="button" class="drag-handle" title="Drag to reorder" aria-label="Drag to reorder">⋮⋮</button>
            <button class="toggle-row-disc-btn" onclick="toggleRowDiscount(this)" title="Hide discount columns for this row">Hide Disc</button>
            <button class="delete-row-btn" onclick="deleteRow(this)">×</button>
        </td>
    `;
    tableBody.appendChild(row);
    setupRowDragHandlers(row);
    updateSlNumbers();

    // Add disc-head class to header cells that are discount related
    // The header th for Disc% is 8th column (index 7), Disc2% is 10th column (index 9)
    updateHeaderClasses();
}

// Update header classes for discount toggle
function updateHeaderClasses() {
    const headers = document.querySelectorAll('.invoice-table thead th');
    if (headers.length >= 8) {
        headers[7].classList.add('disc-head'); // Disc% column
    }
    if (headers.length >= 10) {
        headers[9].classList.add('disc2-head'); // Disc2% column
    }
}

// Delete row from table
function deleteRow(btn) {
    const row = btn.closest('tr');
    if (row) {
        if (document.getElementById('tableBody').children.length > 1) {
            row.remove();
            updateSlNumbers();
            calculateTotals();
        } else {
            alert('At least one row is required');
        }
    }
}

// Update serial numbers according to current row order
function updateSlNumbers() {
    const rows = document.querySelectorAll('#tableBody tr');
    rows.forEach((row, index) => {
        const serialInput = row.children[0].querySelector('input');
        if (serialInput) {
            serialInput.value = index + 1;
        }
    });
    rowCount = rows.length;
}

// Bi-directional discount calculation (when discount is visible)
function handleDiscountCalc(row, changedField) {
    const mrpInput = row.querySelector('.mrp');
    const rateInput = row.querySelector('.rate');
    const discInput = row.querySelector('.discount');

    const mrp = parseFloat(mrpInput.value) || 0;
    const rate = parseFloat(rateInput.value) || 0;
    const discPercent = parseFloat(discInput.value) || 0;

    if (mrp <= 0) return;

    if (changedField === 'mrp' && rate > 0) {
        // MRP changed - auto-calc discount% from MRP and Rate
        const calcDisc = ((mrp - rate) / mrp) * 100;
        discInput.value = calcDisc.toFixed(2);
    } else if (changedField === 'rate' && mrp > 0) {
        // Rate changed - auto-calc discount% from MRP and Rate
        const calcDisc = ((mrp - rate) / mrp) * 100;
        discInput.value = calcDisc.toFixed(2);
    } else if (changedField === 'discount') {
        // Discount% changed - auto-calc Rate from MRP and Discount%
        const calcRate = mrp * (1 - discPercent / 100);
        rateInput.value = calcRate.toFixed(2);
    }
}

// Calculate amounts for each row
function calculateRow(row) {
    const qty = parseFloat(row.querySelector('.quantity').value) || 0;
    const rate = parseFloat(row.querySelector('.rate').value) || 0;
    const mrp = parseFloat(row.querySelector('.mrp').value) || 0;
    const discountPercent = parseFloat(row.querySelector('.discount').value) || 0;
    const discount2Percent = parseFloat(row.querySelector('.discount2').value) || 0;
    const sgst = parseFloat(row.querySelector('.sgst').value) || 0;
    const cgst = parseFloat(row.querySelector('.cgst').value) || 0;

    // Amount = Qty × Rate
    let amount = qty * rate;

    // First discount amount (MRP - Rate) × Qty
    const unitDisc1 = (mrp > rate && mrp > 0) ? (mrp - rate) : 0;
    const disc1Amount = unitDisc1 * qty;

    // Second discount applied on the Amount (not on MRP)
    const disc2Amount = amount * (discount2Percent / 100);
    const taxable = amount - disc2Amount;

    // Total = Taxable + SGST + CGST (tax is 0 in no-GST mode)
    const effSgst = noGstMode ? 0 : sgst;
    const effCgst = noGstMode ? 0 : cgst;
    const sgstAmount = taxable * (effSgst / 100);
    const cgstAmount = taxable * (effCgst / 100);
    const total = taxable + sgstAmount + cgstAmount;

    row.querySelector('.amount').value = amount.toFixed(2);
    row.querySelector('.row-total').value = total.toFixed(2);

    return { amount, taxable, sgstAmount, cgstAmount, total, discAmount: disc1Amount + disc2Amount };
}

// Calculate grand totals
function calculateTotals() {
    let subTotal = 0;
    let totalDiscount = 0;
    let totalSGST = 0;
    let totalCGST = 0;
    let grandTotal = 0;

    const rows = document.querySelectorAll('#tableBody tr');
    rows.forEach(row => {
        const { amount, taxable, sgstAmount, cgstAmount, discAmount } = calculateRow(row);
        subTotal += taxable;
        totalSGST += sgstAmount;
        totalCGST += cgstAmount;
        totalDiscount += discAmount;
    });

    grandTotal = subTotal + totalSGST + totalCGST;

    document.getElementById('subTotal').textContent = subTotal.toFixed(2);
    document.getElementById('totalDiscount').textContent = totalDiscount.toFixed(2);
    document.getElementById('totalSGST').textContent = totalSGST.toFixed(2);
    document.getElementById('totalCGST').textContent = totalCGST.toFixed(2);
    document.getElementById('grandTotal').textContent = grandTotal.toFixed(2);

    // Update footer
    document.getElementById('footerCGST').textContent = totalCGST.toFixed(2);
    document.getElementById('footerSGST').textContent = totalSGST.toFixed(2);
    document.getElementById('footerDiscount').textContent = totalDiscount.toFixed(2);
    document.getElementById('netAmount').textContent = grandTotal.toFixed(2);
}

// Format currency
function formatCurrency(amount) {
    return parseFloat(amount).toFixed(2);
}

function normalizeInvoiceNumber(value) {
    return String(value || '').trim().padStart(5, '0');
}

// Save invoice to localStorage
async function saveInvoice() {
    const invoice = {
        number: normalizeInvoiceNumber(document.getElementById('invoiceNumber').value),
        date: document.getElementById('invoiceDate').value,
        dueDate: document.getElementById('dueDate').value,
        noGstMode,
        party: {
            name: document.getElementById('partyName').value,
            phone: document.getElementById('partyPhone').value,
            address: document.getElementById('partyAddress').value,
            gst: document.getElementById('partyGST').value
        },
        items: [],
        totals: {
            subTotal: document.getElementById('subTotal').textContent,
            discount: document.getElementById('totalDiscount').textContent,
            sgst: document.getElementById('totalSGST').textContent,
            cgst: document.getElementById('totalCGST').textContent,
            grandTotal: document.getElementById('grandTotal').textContent
        },
        savedAt: new Date().toISOString()
    };

    updateSlNumbers();

    // Collect items
    const rows = document.querySelectorAll('#tableBody tr');
    rows.forEach((row, index) => {
        invoice.items.push({
            slNo: index + 1,
            productName: row.querySelector('.product-name').value,
            hsnCode: row.querySelector('.hsn-code').value,
            size: row.querySelector('.size').value,
            quantity: row.querySelector('.quantity').value,
            mrp: row.querySelector('.mrp').value,
            rate: row.querySelector('.rate').value,
            discount: row.querySelector('.discount').value,
            amount: row.querySelector('.amount').value,
            discount2: row.querySelector('.discount2').value,
            sgst: row.querySelector('.sgst').value,
            cgst: row.querySelector('.cgst').value,
            total: row.querySelector('.row-total').value,
            rowId: row.dataset.rowId,
            hideDiscount: row.classList.contains('hide-row-discount')
        });
    });

    try {
        const updatingExisting = editingInvoice;
        const endpoint = updatingExisting ? `/api/invoices/${encodeURIComponent(invoice.number)}` : '/api/invoices';
        const saved = await apiFetch(endpoint, { method: updatingExisting ? 'PUT' : 'POST', body: JSON.stringify(invoice) });
        editingInvoice = updatingExisting;
        const index = appData.invoices.findIndex(inv => normalizeInvoiceNumber(inv.number) === invoice.number);
        if (index >= 0) appData.invoices[index] = saved;
        else appData.invoices.unshift(saved);
        await refreshDirectory();
        if (!updatingExisting) autoGenerateInvoiceNumber();
        alert('Invoice saved to the database successfully!');
    } catch (error) {
        if (error.message.includes('invoice number was just used')) {
            await refreshDirectory();
            document.getElementById('invoiceNumber').value = '00001';
            autoGenerateInvoiceNumber();
        }
        alert(`Invoice was not saved to the database: ${error.message}`);
    }
}

// Load settings
function loadSettings() {
    // Restore no-GST mode state
    if (localStorage.getItem('noGstMode') === '1') {
        noGstMode = true;
        applyNoGstMode();
    }
}

// Load invoice
async function loadInvoice(number) {
    const savedInvoices = appData.invoices;

    if (savedInvoices.length === 0) {
        alert('No saved invoices found');
        return;
    }

    const invoiceList = savedInvoices.map(inv => `${normalizeInvoiceNumber(inv.number)} - ${inv.date || ''}`).join('\n');
    const selected = number || prompt(`Available Invoices:\n\n${invoiceList}\n\nEnter Invoice Number to load:`);

    if (!selected) return;

    const normalizedSelected = normalizeInvoiceNumber(selected);
    const invoice = savedInvoices.find(inv => normalizeInvoiceNumber(inv.number) === normalizedSelected);

    if (!invoice) {
        alert('Invoice not found');
        return;
    }

    // Load invoice data
    document.getElementById('invoiceNumber').value = normalizeInvoiceNumber(invoice.number);
    editingInvoice = true;
    document.getElementById('invoiceDate').value = invoice.date;
    document.getElementById('dueDate').value = invoice.dueDate;
    noGstMode = Boolean(invoice.noGstMode);
    applyNoGstMode();

    // Load party details
    document.getElementById('partyName').value = invoice.party.name || '';
    document.getElementById('partyPhone').value = invoice.party.phone || '';
    document.getElementById('partyAddress').value = invoice.party.address || '';
    document.getElementById('partyGST').value = invoice.party.gst || '';

    // Clear and load items
    const tableBody = document.getElementById('tableBody');
    tableBody.innerHTML = '';

    const items = Array.isArray(invoice.items) ? invoice.items : (Array.isArray(invoice.products) ? invoice.products : []);

    items.forEach((item, index) => {
        rowCount++;
        const row = document.createElement('tr');
        const rowId = item.rowId || ('row-' + Date.now() + '-' + rowCount);
        row.dataset.rowId = rowId;
        rowDiscountState.set(rowId, item.hideDiscount || false);
        if (item.hideDiscount) {
            row.classList.add('hide-row-discount');
        }
        row.innerHTML = `
            <td><input type="text" value="${index + 1}" readonly></td>
            <td><div class="product-field"><textarea class="product-name" rows="1" oninput="autoResizeProductName(this)"></textarea><div class="suggestions"></div></div></td>
            <td><input type="text" class="hsn-code" placeholder="HSN" maxlength="10" pattern="[0-9]{8,10}" title="HSN code must be 8-10 digits"></td>
            <td><input type="text" class="size"></td>
            <td><input type="number" class="quantity" min="0" step="1"></td>
            <td><input type="number" class="mrp" min="0" step="0.01"></td>
            <td><input type="number" class="rate" min="0" step="0.01"></td>
            <td class="disc-cell"><input type="number" class="discount" min="0" max="100" step="0.01"></td>
            <td><input type="number" class="amount" readonly></td>
            <td class="disc2-cell"><input type="number" class="discount2" min="0" max="100" step="0.01"></td>
            <td class="sgst-cell"><input type="number" class="sgst" min="0" max="100" step="0.01"></td>
            <td class="cgst-cell"><input type="number" class="cgst" min="0" max="100" step="0.01"></td>
            <td><input type="number" class="row-total" readonly></td>
            <td class="action-cell">
                <button type="button" class="drag-handle" title="Drag to reorder" aria-label="Drag to reorder">⋮⋮</button>
                <button class="toggle-row-disc-btn" onclick="toggleRowDiscount(this)" title="${item.hideDiscount ? 'Show discount columns for this row' : 'Hide discount columns for this row'}">${item.hideDiscount ? 'Show Disc' : 'Hide Disc'}</button>
                <button class="delete-row-btn" onclick="deleteRow(this)">×</button>
            </td>
        `;
        tableBody.appendChild(row);
        setupRowDragHandlers(row);

        const productNameInput = row.querySelector('.product-name');
        if (productNameInput) productNameInput.value = item.productName || '';

        const hsnInput = row.querySelector('.hsn-code');
        if (hsnInput) hsnInput.value = item.hsnCode || '';

        const sizeInput = row.querySelector('.size');
        if (sizeInput) sizeInput.value = item.size || '';

        const quantityInput = row.querySelector('.quantity');
        if (quantityInput) quantityInput.value = item.quantity || 1;

        const mrpInput = row.querySelector('.mrp');
        if (mrpInput) mrpInput.value = item.mrp || '';

        const rateInput = row.querySelector('.rate');
        if (rateInput) rateInput.value = item.rate || '';

        const discountInput = row.querySelector('.discount');
        if (discountInput) discountInput.value = item.discount || 0;

        const amountInput = row.querySelector('.amount');
        if (amountInput) amountInput.value = item.amount || '';

        const discount2Input = row.querySelector('.discount2');
        if (discount2Input) discount2Input.value = item.discount2 || 0;

        const sgstInput = row.querySelector('.sgst');
        if (sgstInput) sgstInput.value = item.sgst || 2.5;

        const cgstInput = row.querySelector('.cgst');
        if (cgstInput) cgstInput.value = item.cgst || 2.5;

        const totalInput = row.querySelector('.row-total');
        if (totalInput) totalInput.value = item.total || '';
    });

    updateSlNumbers();
    updateHeaderClasses();
    calculateTotals();

    // Resize product name textareas after loading saved data
    document.querySelectorAll('.product-name').forEach(textarea => {
        autoResizeProductName(textarea);
    });

    alert('Invoice loaded successfully!');
}

// Save as PDF
function saveAsPDF() {
    window.print();
}

// Auto-resize product name textarea as user types
function autoResizeProductName(textarea) {
    textarea.style.height = 'auto';
    textarea.style.height = textarea.scrollHeight + 'px';
}

// Auto-generate next invoice number
function autoGenerateInvoiceNumber() {
    const currentNumber = document.getElementById('invoiceNumber').value;
    if (currentNumber === '00001' || currentNumber === '') {
        const savedInvoices = appData.invoices || [];
        let nextNumber = 1;

        if (savedInvoices.length > 0) {
            nextNumber = Math.max(0, ...savedInvoices.map(invoice => parseInt(invoice.number, 10) || 0)) + 1;
        }

        document.getElementById('invoiceNumber').value = String(nextNumber).padStart(5, '0');
    }
}

async function persistProductFromRow(row) {
    if (!row || !localStorage.getItem('invoiceApiKey')) return;
    const name = row.querySelector('.product-name').value.trim();
    if (!name) return;
    const product = {
        name,
        hsnCode: row.querySelector('.hsn-code').value,
        size: row.querySelector('.size').value,
        mrp: row.querySelector('.mrp').value,
        rate: row.querySelector('.rate').value,
        discount: row.querySelector('.discount').value,
        discount2: row.querySelector('.discount2').value,
        sgst: row.querySelector('.sgst').value,
        cgst: row.querySelector('.cgst').value
    };
    try {
        const saved = await apiFetch('/api/products', { method: 'POST', body: JSON.stringify(product) });
        const index = appData.products.findIndex(item => item.id === saved.id);
        if (index >= 0) appData.products[index] = saved;
        else appData.products.push(saved);
        updateBadges();
    } catch (error) { showConnection(false, error.message); }
}

function resetInvoice() {
    editingInvoice = false;
    document.getElementById('invoiceNumber').value = '00001';
    document.getElementById('partyName').value = '';
    document.getElementById('partyPhone').value = '';
    document.getElementById('partyAddress').value = '';
    document.getElementById('partyGST').value = '';
    document.getElementById('tableBody').innerHTML = '';
    rowCount = 0;
    initializeDates();
    addRow();
    autoGenerateInvoiceNumber();
    calculateTotals();
}