// @ts-nocheck
// Generated original demo logic; lifecycle bindings are supplied by HomeRuntime.
export function initializeHome(scope) {
const { document, window, setTimeout, clearTimeout, requestAnimationFrame, cancelAnimationFrame, MutationObserver, ResizeObserver, IntersectionObserver, queueMicrotask } = scope;
(() => { let theme = 'dark'; try {
    if (localStorage.getItem('wiit-home-theme') === 'light')
        theme = 'light';
}
catch { } document.documentElement.dataset.theme = theme; })();

(() => {
    const $ = selector => document.querySelector(selector);
    const form = $('#editor'), price = $('#dish-price'), name = $('#dish-name'), description = $('#dish-description'), toggle = $('#available'), status = $('#editor-status');
    const photoOne = $('.cover-photo').src, photoTwo = $('.editor-dish img').src;
    const breadPhoto = JSON.parse(document.getElementById('naan-photo').textContent);
    const moneyFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
    const money = paise => moneyFormatter.format(paise / 100).replace(/\.00$/, '');
    const dishes = [
        { id: 'paneer', name: 'Paneer makhani', description: 'Tomato, cream & fresh coriander', price: 28000, category: 'mains', image: photoOne, available: true },
        { id: 'naan', name: 'Butter naan', description: 'Freshly baked, brushed with butter', price: 6000, category: 'breads', image: breadPhoto, available: true },
        { id: 'roti', name: 'Tandoori roti', description: 'Whole wheat, warm from the tandoor', price: 4000, category: 'breads', available: true },
        { id: 'lassi', name: 'Sweet lassi', description: 'Yoghurt, cardamom, a little sweetness', price: 10000, category: 'drinks', available: true },
        { id: 'lime', name: 'Lime soda', description: 'Fresh lime, soda, sweet or salted', price: 8000, category: 'drinks', available: true }
    ];
    const originalPaneer = { ...dishes[0] };
    let draftAvailable = true, restaurant = 'The Courtyard', look = 'editorial', accent = '#435940', heroSelected = 'paneer';
    const cart = new Map();
    const make = (tag, className, text) => { const element = document.createElement(tag); if (className)
        element.className = className; if (text !== undefined)
        element.textContent = text; return element; };
    const guest = $('#playground .guest');
    guest.insertAdjacentHTML('beforeend', '<div class="order-bar"><button class="button" type="button" id="review-order" disabled><span>Review demo order</span><span id="order-total">₹0</span></button><div class="order-meta"><span id="order-count">Add a dish to start</span><button class="clear-order" type="button" id="clear-order" hidden>Clear order</button></div></div><p class="cart-status" id="cart-status" role="status" aria-live="polite"></p>');
    $('.style-copy .looks').insertAdjacentHTML('afterend', '<div class="restaurant-field"><label for="restaurant-name">Restaurant name</label><input id="restaurant-name" type="text" maxlength="36" value="The Courtyard" aria-describedby="appearance-status"></div><div class="accent-group" role="group" aria-label="Menu accent colour"><span>Accent colour</span><button class="accent-chip" type="button" data-accent="#435940" aria-label="Forest accent" aria-pressed="true" style="--swatch:#435940"><span></span></button><button class="accent-chip" type="button" data-accent="#943c2f" aria-label="Terracotta accent" aria-pressed="false" style="--swatch:#943c2f"><span></span></button><button class="accent-chip" type="button" data-accent="#304b69" aria-label="Ink blue accent" aria-pressed="false" style="--swatch:#304b69"><span></span></button></div><p class="appearance-status" id="appearance-status" role="status" aria-live="polite"></p>');
    const dialog = make('dialog', 'order-dialog');
    dialog.setAttribute('aria-labelledby', 'order-dialog-title');
    dialog.insertAdjacentHTML('beforeend', '<div class="dialog-head"><h2 id="order-dialog-title">Your demo order</h2><button class="dialog-close" type="button" aria-label="Close order preview">×</button></div><div id="receipt-items"></div><div class="receipt-total"><span>Total</span><span id="receipt-total"></span></div><p class="receipt-note">This is a preview. No order has been sent to a restaurant and no payment will be taken.</p><button class="button" type="button" id="continue-browsing">Continue browsing <span aria-hidden="true">↗</span></button>');
    document.body.append(dialog);
    const cartTotals = () => dishes.reduce((total, dish) => { const count = cart.get(dish.id) || 0; total.count += count; total.price += count * dish.price; return total; }, { count: 0, price: 0 });
    function itemView(dish, interactive) {
        const item = make('div', 'guest-item' + (dish.image ? '' : ' has-no-photo'));
        if (dish.id === 'paneer')
            item.dataset.paneer = '';
        item.classList.toggle('unavailable', !dish.available);
        if (dish.image) {
            const img = make('img');
            img.src = dish.image;
            img.alt = dish.name;
            img.width = 100;
            img.height = 100;
            item.append(img);
        }
        const content = make('div'), headline = make('div', 'dish-topline'), cost = make('span', 'dish-price', money(dish.price));
        if (dish.id === 'paneer')
            cost.dataset.livePrice = '';
        headline.append(make('h3', '', dish.name), cost);
        content.append(headline, make('p', '', dish.description));
        if (!dish.available) {
            const unavailable = make('span', 'sold-out', 'Unavailable today');
            unavailable.dataset.unavailable = '';
            content.append(unavailable);
        }
        if (interactive) {
            const actions = make('div', 'dish-actions');
            const quantity = cart.get(dish.id) || 0;
            const actionButton = (action, label, text) => { const button = make('button', '', text); button.type = 'button'; button.dataset.cartAction = action; button.dataset.item = dish.id; button.id = 'cart-' + action + '-' + dish.id; button.setAttribute('aria-label', label); return button; };
            if (quantity) {
                const stepper = make('div', 'quantity');
                stepper.setAttribute('role', 'group');
                stepper.setAttribute('aria-label', dish.name + ' quantity');
                const amount = make('output', '', String(quantity));
                amount.setAttribute('aria-label', 'Quantity of ' + dish.name);
                const increase = actionButton('add', 'Add one ' + dish.name, '+');
                increase.disabled = quantity >= 20;
                stepper.append(actionButton('remove', 'Remove one ' + dish.name, '−'), amount, increase);
                actions.append(stepper);
            }
            else {
                const add = actionButton('add', 'Add ' + dish.name, dish.available ? 'Add +' : 'Unavailable');
                add.className = 'add-dish';
                add.disabled = !dish.available;
                actions.append(add);
            }
            content.append(actions);
        }
        item.append(content);
        return item;
    }
    function renderCart() { const total = cartTotals(); $('#order-total').textContent = money(total.price); $('#review-order').disabled = total.count === 0; $('#order-count').textContent = total.count ? total.count + ' ' + (total.count === 1 ? 'item' : 'items') + ' in your order' : 'Add a dish to start'; $('#clear-order').hidden = total.count === 0; renderJourney(); }
    function applyAppearance() {
        document.querySelectorAll('.guest').forEach(menu => { menu.dataset.look = look; menu.style.setProperty('--menu-accent', accent); menu.querySelector('.guest-header h3').textContent = restaurant; });
        const heading = $('.cover-name');
        heading.replaceChildren(document.createTextNode(restaurant), make('small', '', 'Lunch menu'));
        heading.style.color = '';
        document.querySelectorAll('.workspace-restaurant,.loyalty-wordmark').forEach(element => element.textContent = restaurant);
        document.querySelectorAll('.look-button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.look === look)));
        document.querySelectorAll('.accent-chip').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.accent === accent)));
        renderJourney();
    }
    function renderMenus() {
        document.querySelectorAll('[data-category-panel]').forEach(panel => panel.replaceChildren(...dishes.filter(dish => dish.category === panel.dataset.categoryPanel).map(dish => itemView(dish, true))));
        const preview = $('#style-preview');
        if (!preview.hasAttribute('data-native-menu')) {
            preview.querySelectorAll('.guest-item').forEach(item => item.remove());
            preview.append(itemView(dishes[0], false), itemView(dishes.find(dish => dish.id === 'naan'), false));
        }
        $('.cover-dish .dish-title').textContent = dishes[0].name;
        $('.hero-price').textContent = money(dishes[0].price);
        $('.editor-dish h3').textContent = dishes[0].name;
        renderCart();
        applyAppearance();
        renderHero();
        renderBill();
    }
    function renderHero() {
        const dish = dishes.find(item => item.id === heroSelected) || dishes[0], photo = $('.cover-photo');
        if (photo.dataset.dish !== dish.id) {
            photo.src = dish.image;
            photo.alt = dish.name;
            photo.dataset.dish = dish.id;
            if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
                photo.animate([{ opacity: .7 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
        }
        document.querySelectorAll('[data-hero-item]').forEach(button => { const item = dishes.find(entry => entry.id === button.dataset.heroItem); button.setAttribute('aria-pressed', String(item.id === heroSelected)); button.setAttribute('aria-label', 'Preview ' + item.name + ', ' + money(item.price)); });
        $('.cover-description').textContent = dish.available ? dish.description : 'Unavailable today';
        const bread = dishes.find(item => item.id === 'naan');
        $('.second-name').textContent = bread.name;
        $('.second-price').textContent = money(bread.price);
    }
    function pulse() { document.querySelectorAll('.guest,.menu-cover').forEach(menu => { menu.classList.remove('is-updated'); void menu.offsetWidth; menu.classList.add('is-updated'); }); }
    const dirty = () => { status.classList.remove('error'); status.textContent = 'Unsaved changes'; [price, name, description].forEach(field => field.removeAttribute('aria-invalid')); };
    [price, name, description].forEach(field => scope.listen(field, 'input', dirty));
    scope.listen(toggle, 'click', () => { draftAvailable = !draftAvailable; toggle.setAttribute('aria-checked', String(draftAvailable)); dirty(); });
    scope.listen(form, 'submit', event => {
        event.preventDefault();
        const value = Number(price.value), dishName = name.value.trim(), dishDescription = description.value.trim();
        const fail = (field, message) => { field.setAttribute('aria-invalid', 'true'); status.classList.add('error'); status.textContent = message; field.focus(); };
        if (!dishName || dishName.length > 40)
            return fail(name, 'Enter a dish name with 1 to 40 characters.');
        if (dishDescription.length > 120)
            return fail(description, 'Keep the description to 120 characters.');
        if (price.value.trim() === '' || !Number.isFinite(value) || value < 0 || value > 1000000 || Math.abs(value * 100 - Math.round(value * 100)) > .00001)
            return fail(price, 'Enter a price from ₹0 to ₹10,00,000, with up to two decimal places.');
        [price, name, description].forEach(field => field.removeAttribute('aria-invalid'));
        status.classList.remove('error');
        Object.assign(dishes[0], { name: dishName, description: dishDescription, price: Math.round(value * 100), available: draftAvailable });
        const removed = !draftAvailable && cart.has('paneer');
        if (removed)
            cart.delete('paneer');
        renderMenus();
        pulse();
        status.textContent = 'Preview updated. ' + dishName + (draftAvailable ? ' is available.' : ' is unavailable today.') + (removed ? ' Removed from the demo order.' : '');
    });
    scope.listen(guest, 'click', event => {
        const button = event.target.closest('[data-cart-action]');
        if (!button || button.disabled)
            return;
        const dish = dishes.find(item => item.id === button.dataset.item);
        if (!dish || !dish.available)
            return;
        const current = cart.get(dish.id) || 0, next = button.dataset.cartAction === 'add' ? Math.min(current + 1, 20) : Math.max(current - 1, 0);
        if (next)
            cart.set(dish.id, next);
        else
            cart.delete(dish.id);
        const focusId = next ? button.id : 'cart-add-' + dish.id;
        renderMenus();
        document.getElementById(focusId)?.focus({ preventScroll: true });
        $('#cart-status').textContent = (next ? 'Quantity of ' + dish.name + ': ' + next : dish.name + ' removed.') + ' Order total ' + money(cartTotals().price) + '.';
    });
    scope.listen($('#clear-order'), 'click', () => { cart.clear(); renderMenus(); $('#cart-status').textContent = 'Your demo order is cleared.'; $('#tab-mains').focus({ preventScroll: true }); });
    scope.listen($('#review-order'), 'click', () => {
        const receipt = $('#receipt-items');
        receipt.replaceChildren();
        dishes.forEach(dish => { const quantity = cart.get(dish.id) || 0; if (!quantity)
            return; const row = make('div', 'receipt-row'), info = make('div', '', dish.name); info.append(make('small', '', quantity + ' × ' + money(dish.price))); row.append(info, make('span', '', money(quantity * dish.price))); receipt.append(row); });
        $('#receipt-total').textContent = money(cartTotals().price);
        dialog.showModal();
    });
    scope.listen(dialog.querySelector('.dialog-close'), 'click', () => dialog.close());
    scope.listen($('#continue-browsing'), 'click', () => dialog.close());
    scope.listen(dialog, 'click', event => { if (event.target !== dialog)
        return; const bounds = dialog.getBoundingClientRect(); if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)
        dialog.close(); });
    const tabs = [...document.querySelectorAll('[data-category]')];
    function selectTab(tab) { tabs.forEach(item => { const selected = item === tab; item.setAttribute('aria-selected', String(selected)); item.tabIndex = selected ? 0 : -1; }); document.querySelectorAll('[data-category-panel]').forEach(panel => panel.hidden = panel.dataset.categoryPanel !== tab.dataset.category); document.getElementById('category-content').setAttribute('aria-labelledby', tab.id); }
    tabs.forEach((tab, index) => { scope.listen(tab, 'click', () => selectTab(tab)); scope.listen(tab, 'keydown', event => { let next; if (event.key === 'ArrowRight')
        next = (index + 1) % tabs.length; if (event.key === 'ArrowLeft')
        next = (index + tabs.length - 1) % tabs.length; if (event.key === 'Home')
        next = 0; if (event.key === 'End')
        next = tabs.length - 1; if (next !== undefined) {
        event.preventDefault();
        selectTab(tabs[next]);
        tabs[next].focus();
    } }); });
    document.querySelectorAll('.look-button').forEach(button => scope.listen(button, 'click', () => { look = button.dataset.look; applyAppearance(); pulse(); $('#appearance-status').textContent = button.textContent.trim() + ' applied to both menus.'; }));
    document.querySelectorAll('.accent-chip').forEach(button => scope.listen(button, 'click', () => { accent = button.dataset.accent; applyAppearance(); $('#appearance-status').textContent = button.getAttribute('aria-label') + ' applied.'; }));
    scope.listen($('#restaurant-name'), 'input', event => { const value = event.target.value.trim(); if (!value || value.length > 36) {
        event.target.setAttribute('aria-invalid', 'true');
        $('#appearance-status').textContent = 'Enter a restaurant name with 1 to 36 characters.';
        return;
    } event.target.removeAttribute('aria-invalid'); restaurant = value; applyAppearance(); $('#appearance-status').textContent = 'Restaurant name updated.'; });
    scope.listen($('#reset-demo'), 'click', () => { Object.assign(dishes[0], originalPaneer); cart.clear(); draftAvailable = true; restaurant = 'The Courtyard'; look = 'editorial'; accent = '#435940'; heroSelected = 'paneer'; name.value = dishes[0].name; description.value = dishes[0].description; price.value = '280'; toggle.setAttribute('aria-checked', 'true'); $('#restaurant-name').value = restaurant; [name, description, price, $('#restaurant-name')].forEach(field => field.removeAttribute('aria-invalid')); status.classList.remove('error'); status.textContent = 'Demo reset. Try a new menu.'; $('#appearance-status').textContent = ''; $('#cart-status').textContent = ''; selectTab(tabs[0]); renderMenus(); pulse(); });
    const editCover = () => { window.wiitScrollTo(form, { block: 'center' }); name.focus({ preventScroll: true }); };
    scope.listen($('.hero-edit'), 'click', editCover);
    document.querySelectorAll('[data-hero-item]').forEach(button => scope.listen(button, 'click', () => { heroSelected = button.dataset.heroItem; renderHero(); $('.hero-preview-status').textContent = 'Showing ' + dishes.find(item => item.id === heroSelected).name + '.'; }));
    // Local product previews: no restaurant data, payments or live orders are changed.
    let activeModule = 'orders', orderPhase = 'new', selectedTable = '04', stamps = 3, billPreview = false, journey = 'guests';
    const billQuantities = { paneer: 2, naan: 2 };
    const exampleOrders = [
        { id: 104, table: '04', items: ['2 × Paneer makhani', '2 × Butter naan'], total: 68000, phase: 'new' },
        { id: 105, table: '02', items: ['1 × Paneer makhani', '1 × Lime soda'], total: 36000, phase: 'preparing' },
        { id: 106, table: '07', items: ['2 × Butter naan', '1 × Sweet lassi'], total: 22000, phase: 'ready' }
    ];
    let serviceOrders = exampleOrders.map(order => ({ ...order }));
    const team = [{ id: 'manager', title: 'Manager', area: 'Front of house', role: 'Manager access', present: true }, { id: 'kitchen', title: 'Kitchen lead', area: 'Kitchen', role: 'Kitchen access', present: true }, { id: 'server', title: 'Server', area: 'Floor team', role: 'Server access', present: false }];
    const phaseNames = { new: 'New', preparing: 'Preparing', ready: 'Ready' };
    function renderJourney() {
        const content = $('#journey-content'), dish = dishes[0], quantity = cart.get('paneer') || 0, order = serviceOrders.find(item => item.id === 104);
        content.replaceChildren();
        document.querySelectorAll('[data-journey]').forEach(tab => { const selected = tab.dataset.journey === journey; tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1; });
        $('#journey-card').setAttribute('aria-labelledby', 'journey-tab-' + journey);
        const top = make('div', 'journey-top');
        top.append(make('span', 'journey-label', journey === 'guests' ? 'The guest menu' : journey === 'service' ? 'From order to table' : 'A reason to return'), make('span', 'journey-mark', 'WIIT / DEMO'));
        content.append(top, make('h2', 'journey-brand', restaurant));
        const action = make('button', 'journey-action');
        action.type = 'button';
        action.dataset.journeyAction = '';
        if (journey === 'guests') {
            content.append(make('p', 'journey-caption', quantity ? quantity + ' in your demo order.' : 'Good food. A menu to match.'));
            const row = make('div', 'journey-dish'), img = make('img');
            img.src = dish.image;
            img.alt = dish.name;
            img.width = 57;
            img.height = 60;
            const words = make('div');
            words.append(make('strong', '', dish.name), make('span', '', money(dish.price)));
            row.append(img, words);
            content.append(row);
            action.append(make('span', '', !dish.available ? 'Unavailable today' : quantity >= 20 ? '20 added to demo order' : quantity ? 'Add another to order' : 'Try adding a dish'), make('span', '', quantity >= 20 ? '✓' : '+'));
            action.disabled = !dish.available || quantity >= 20;
        }
        else if (journey === 'service') {
            content.append(make('p', 'journey-caption', 'Table 04 · Order #104'));
            const items = make('div', 'journey-ticket-items');
            order.items.forEach(line => items.append(make('p', '', line)));
            content.append(items);
            const state = make('div', 'journey-order-line');
            state.append(make('span', '', order.phase === 'served' ? 'Served' : phaseNames[order.phase]), make('span', '', money(order.total)));
            content.append(state);
            action.append(make('span', '', ({ new: 'Send to the kitchen', preparing: 'Ready for the table', ready: 'Mark as served', served: 'Served. On to the next.' })[order.phase]), make('span', '', order.phase === 'served' ? '✓' : '→'));
            action.disabled = order.phase === 'served';
            action.style.marginTop = '17px';
        }
        else {
            content.append(make('p', 'journey-caption', 'A little thank you for coming back.'));
            const row = make('div', 'journey-stamps');
            row.setAttribute('aria-label', stamps + ' of 5 stamps collected');
            for (let index = 1; index <= 5; index++) {
                const stamp = make('span', 'journey-stamp' + (index <= stamps ? ' filled' : ''), index <= stamps ? '✓' : String(index));
                stamp.setAttribute('aria-hidden', 'true');
                row.append(stamp);
            }
            content.append(row, make('p', 'journey-caption', stamps === 5 ? 'An example dessert reward, unlocked.' : stamps + ' of 5 visits. A dessert on the fifth.'));
            action.append(make('span', '', stamps === 5 ? 'Reward unlocked' : 'Try adding a visit'), make('span', '', stamps === 5 ? '✓' : '+'));
            action.disabled = stamps === 5;
            action.style.marginTop = '18px';
        }
        content.append(action);
        const foot = make('div', 'journey-card-foot'), explore = make('button', 'journey-explore', journey === 'guests' ? 'Open the full menu ↗' : journey === 'service' ? 'Explore service ↗' : 'Explore loyalty ↗'), reset = make('button', 'journey-reset', 'Reset');
        explore.type = reset.type = 'button';
        explore.dataset.journeyExplore = '';
        reset.dataset.journeyReset = '';
        foot.append(explore, reset);
        content.append(foot);
        $('#journey-outcome').textContent = ({ guests: 'Give guests a menu that feels like your restaurant.', service: 'Keep the kitchen and the floor on the same order.', regulars: 'Give your regulars something to come back for.' })[journey];
    }
    const journeyTabs = [...document.querySelectorAll('[data-journey]')];
    journeyTabs.forEach((tab, index) => { scope.listen(tab, 'click', () => { journey = tab.dataset.journey; renderJourney(); }); scope.listen(tab, 'keydown', event => { let next; if (event.key === 'ArrowRight')
        next = (index + 1) % journeyTabs.length; if (event.key === 'ArrowLeft')
        next = (index + journeyTabs.length - 1) % journeyTabs.length; if (event.key === 'Home')
        next = 0; if (event.key === 'End')
        next = journeyTabs.length - 1; if (next !== undefined) {
        event.preventDefault();
        journey = journeyTabs[next].dataset.journey;
        renderJourney();
        journeyTabs[next].focus();
    } }); });
    scope.listen($('#journey-content'), 'click', event => {
        const button = event.target.closest('button');
        if (!button || button.disabled)
            return;
        if (button.hasAttribute('data-journey-explore')) {
            selectModule(({ guests: 'menus', service: 'orders', regulars: 'loyalty' })[journey], true);
            window.wiitScrollTo($('#workspace-demo'));
            return;
        }
        const reset = button.hasAttribute('data-journey-reset');
        if (journey === 'guests') {
            if (reset)
                cart.delete('paneer');
            else if (dishes[0].available)
                cart.set('paneer', Math.min(20, (cart.get('paneer') || 0) + 1));
            renderMenus();
        }
        else if (journey === 'service') {
            const order = serviceOrders.find(item => item.id === 104);
            order.phase = reset ? 'new' : ({ new: 'preparing', preparing: 'ready', ready: 'served' }[order.phase] || order.phase);
            selectedTable = '04';
            if (order.phase !== 'served')
                orderPhase = order.phase;
            renderService();
            $('#service-status').textContent = 'Demo order #104: ' + (phaseNames[order.phase] || 'Served') + '.';
        }
        else {
            stamps = reset ? 3 : Math.min(5, stamps + 1);
            renderStamps();
        }
        $('#journey-content').querySelector(reset ? '[data-journey-reset]' : '[data-journey-action]:not(:disabled),[data-journey-reset]')?.focus({ preventScroll: true });
    });
    const moduleTabs = [...document.querySelectorAll('[data-module]')];
    function selectModule(key, focusPanel = false) {
        activeModule = key;
        moduleTabs.forEach(tab => { const selected = tab.dataset.module === key; tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1; });
        document.querySelectorAll('[data-module-panel]').forEach(panel => panel.hidden = panel.dataset.modulePanel !== key);
        if (focusPanel)
            document.getElementById('module-' + key).focus({ preventScroll: true });
    }
    moduleTabs.forEach((tab, index) => { scope.listen(tab, 'click', () => selectModule(tab.dataset.module)); scope.listen(tab, 'keydown', event => { let next; if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
        next = (index + 1) % moduleTabs.length; if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
        next = (index + moduleTabs.length - 1) % moduleTabs.length; if (event.key === 'Home')
        next = 0; if (event.key === 'End')
        next = moduleTabs.length - 1; if (next !== undefined) {
        event.preventDefault();
        selectModule(moduleTabs[next].dataset.module);
        moduleTabs[next].focus();
    } }); });
    const mobileModules = matchMedia('(max-width:600px)');
    const syncModuleOrientation = () => $('.workspace-tabs').setAttribute('aria-orientation', mobileModules.matches ? 'horizontal' : 'vertical');
    scope.listen(mobileModules, 'change', syncModuleOrientation);
    syncModuleOrientation();
    function renderService() {
        const board = $('#service-board'), filters = $('.order-phase-filter');
        const active = serviceOrders.filter(order => order.phase !== 'served');
        $('#summary-tickets').textContent = String(active.length);
        $('#summary-tables').textContent = String(new Set(active.map(order => order.table)).size);
        $('#summary-ready').textContent = String(active.filter(order => order.phase === 'ready').length);
        let counter = $('#orders-nav-count');
        if (!counter) {
            counter = make('span', 'workspace-nav-count');
            counter.id = 'orders-nav-count';
            $('#module-tab-orders').append(counter);
        }
        counter.textContent = String(active.length);
        board.replaceChildren();
        const floor = make('section', 'floor-panel');
        floor.setAttribute('aria-label', 'Example restaurant tables');
        const floorHead = make('div', 'floor-heading'), floorTitle = make('div');
        floorTitle.append(make('h3', '', 'The floor'), make('p', '', 'Select a table to view its ticket.'));
        floorHead.append(floorTitle, make('span', 'floor-total', '6 tables'));
        floor.append(floorHead);
        const map = make('div', 'floor-map');
        map.dataset.empty = String(active.length === 0);
        ['01', '02', '03', '04', '05', '07'].forEach(id => {
            const order = active.find(item => item.table === id), phase = order ? order.phase : 'idle';
            const button = make('button', 'floor-table');
            button.type = 'button';
            button.dataset.floorTable = id;
            button.dataset.phase = phase;
            button.setAttribute('aria-pressed', String(selectedTable === id));
            button.setAttribute('aria-label', 'Table ' + id + ', ' + (order ? phaseNames[phase] + ' order ' + order.id : 'no active ticket'));
            const shape = make('span', 'table-shape', id);
            shape.setAttribute('aria-hidden', 'true');
            shape.append(make('i', 'table-seats'));
            button.append(shape, make('span', 'table-caption', order ? phaseNames[phase] : 'Available'));
            map.append(button);
        });
        floor.append(map);
        const legend = make('div', 'floor-legend');
        ['new', 'preparing', 'ready'].forEach(phase => { const label = make('span', '', phaseNames[phase]); label.dataset.phase = phase; legend.append(label); });
        floor.append(legend);
        board.append(floor);
        const queue = make('section', 'queue-panel');
        queue.setAttribute('aria-label', 'Kitchen ticket queue');
        const queueHead = make('div', 'queue-heading');
        queueHead.append(make('h3', '', 'Kitchen queue'));
        if (selectedTable) {
            const clear = make('button', 'queue-clear', 'Table ' + selectedTable + ' ×');
            clear.type = 'button';
            clear.dataset.clearTable = '';
            clear.setAttribute('aria-label', 'Clear table filter');
            queueHead.append(clear);
        }
        else
            queueHead.append(make('span', 'queue-context', phaseNames[orderPhase] + ' tickets'));
        queue.append(queueHead, filters);
        Object.entries(phaseNames).forEach(([key, label]) => { const filter = filters.querySelector('[data-order-phase="' + key + '"]'); filter.textContent = label + ' ' + active.filter(order => order.phase === key).length; filter.setAttribute('aria-pressed', String(key === orderPhase)); });
        const visible = active.filter(order => selectedTable ? order.table === selectedTable : order.phase === orderPhase), feed = make('div', 'ticket-feed');
        visible.forEach(order => {
            const ticket = make('article', 'kitchen-ticket');
            ticket.dataset.orderId = String(order.id);
            ticket.dataset.phase = order.phase;
            const head = make('div', 'ticket-head'), identity = make('div', 'ticket-identity');
            identity.append(make('b', '', 'Order #' + order.id), make('span', '', 'Table ' + order.table));
            const badge = make('span', 'ticket-phase', phaseNames[order.phase]);
            badge.dataset.phase = order.phase;
            head.append(identity, badge);
            const items = make('div', 'ticket-items');
            order.items.forEach(line => items.append(make('p', '', line)));
            const footer = make('div', 'ticket-footer'), action = make('button', 'ticket-action', order.phase === 'new' ? 'Start preparing →' : order.phase === 'preparing' ? 'Mark ready →' : 'Mark served ✓');
            action.type = 'button';
            action.dataset.advanceOrder = String(order.id);
            action.setAttribute('aria-label', (order.phase === 'new' ? 'Start preparing' : order.phase === 'preparing' ? 'Mark ready' : 'Mark served') + ' order ' + order.id);
            footer.append(make('p', 'ticket-total', money(order.total)), action);
            ticket.append(head, items, footer);
            feed.append(ticket);
        });
        if (!visible.length) {
            const empty = make('div', 'empty-ticket');
            empty.append(make('p', '', selectedTable ? 'No active ticket at Table ' + selectedTable + '.' : 'No ' + phaseNames[orderPhase].toLowerCase() + ' tickets.'));
            const reset = make('button', 'quiet-button', 'View active tickets');
            reset.type = 'button';
            reset.dataset.clearTable = '';
            empty.append(reset);
            feed.append(empty);
        }
        queue.append(feed);
        board.append(queue);
        renderJourney();
    }
    scope.listen($('#service-board'), 'click', event => {
        const table = event.target.closest('[data-floor-table]');
        if (table) {
            selectedTable = table.dataset.floorTable;
            const order = serviceOrders.find(item => item.table === selectedTable && item.phase !== 'served');
            if (order)
                orderPhase = order.phase;
            renderService();
            document.querySelector('[data-floor-table="' + selectedTable + '"]').focus({ preventScroll: true });
            $('#service-status').textContent = 'Showing Table ' + selectedTable + '.';
            return;
        }
        if (event.target.closest('[data-clear-table]')) {
            selectedTable = null;
            const first = serviceOrders.find(item => item.phase !== 'served');
            if (first)
                orderPhase = first.phase;
            renderService();
            document.querySelector('[data-order-phase="' + orderPhase + '"]').focus({ preventScroll: true });
            return;
        }
        const button = event.target.closest('[data-advance-order]');
        if (!button)
            return;
        const order = serviceOrders.find(item => item.id === Number(button.dataset.advanceOrder));
        if (!order)
            return;
        const next = { new: 'preparing', preparing: 'ready', ready: 'served' }[order.phase];
        if (!next)
            return;
        order.phase = next;
        if (next !== 'served')
            orderPhase = next;
        renderService();
        const remaining = serviceOrders.filter(item => item.phase !== 'served').length;
        $('#service-status').textContent = 'Order #' + order.id + ' ' + (next === 'served' ? 'served.' : next === 'ready' ? 'ready for the table.' : 'sent to preparation.') + ' ' + remaining + ' active example ' + (remaining === 1 ? 'ticket.' : 'tickets.');
        const focusTarget = $('[data-advance-order="' + order.id + '"]') || $('#reset-service');
        focusTarget.focus({ preventScroll: true });
    });
    document.querySelectorAll('[data-order-phase]').forEach(button => scope.listen(button, 'click', () => { selectedTable = null; orderPhase = button.dataset.orderPhase; renderService(); document.querySelector('[data-order-phase="' + orderPhase + '"]').focus({ preventScroll: true }); }));
    scope.listen($('#reset-service'), 'click', () => { serviceOrders = exampleOrders.map(order => ({ ...order })); orderPhase = 'new'; selectedTable = '04'; renderService(); $('#service-status').textContent = 'Example service reset. Select a table to view its ticket.'; });
    function renderBill() {
        let total = 0;
        ['paneer', 'naan'].forEach((id, index) => { const dish = dishes.find(item => item.id === id), quantity = billQuantities[id], amount = quantity * dish.price; total += amount; $('#bill-quantity-' + id).textContent = String(quantity); $('#bill-amount-' + id).textContent = money(amount); const label = document.querySelectorAll('.bill-line')[index].firstElementChild; label.replaceChildren(document.createTextNode(dish.name), make('small', '', money(dish.price) + ' each')); document.querySelectorAll('[data-bill-item="' + id + '"]').forEach(button => button.disabled = Number(button.dataset.billDelta) < 0 ? quantity === 0 : quantity === 20); });
        $('#bill-total').textContent = money(total);
        $('#preview-bill').disabled = total === 0;
        $('#preview-bill').textContent = billPreview ? 'Edit bill ←' : 'Preview bill ↗';
        $('#bill-stage').textContent = billPreview ? 'Bill preview' : 'Draft bill';
    }
    document.querySelectorAll('[data-bill-item]').forEach(button => scope.listen(button, 'click', () => { const id = button.dataset.billItem; billQuantities[id] = Math.max(0, Math.min(20, billQuantities[id] + Number(button.dataset.billDelta))); billPreview = false; renderBill(); $('#bill-status').textContent = 'Item subtotal updated. Nothing is issued or charged.'; }));
    scope.listen($('#preview-bill'), 'click', () => { billPreview = !billPreview; renderBill(); $('#bill-status').textContent = billPreview ? 'Bill preview ready. No invoice issued or payment taken.' : 'Draft bill. Try changing the quantities.'; });
    function renderTeam() {
        const list = $('#team-list');
        list.replaceChildren();
        team.forEach(person => { const row = make('div', 'team-row'), identity = make('div', 'team-person'), words = make('span', '', person.title); words.append(make('small', '', person.role)); identity.append(make('span', 'team-initial', person.title.slice(0, 1)), words); const presence = make('span', 'team-presence' + (person.present ? '' : ' is-away'), person.present ? 'Present' : 'Not checked in'); const button = make('button', 'team-attendance', person.present ? 'Mark absent' : 'Mark present'); button.type = 'button'; button.dataset.attendance = person.id; button.setAttribute('aria-label', (person.present ? 'Mark absent' : 'Mark present') + ': ' + person.title); row.append(identity, make('span', 'team-place', person.area), presence, button); list.append(row); });
        $('#team-present').textContent = team.filter(person => person.present).length + ' of ' + team.length + ' present';
    }
    scope.listen($('#team-list'), 'click', event => { const button = event.target.closest('[data-attendance]'); if (!button)
        return; const person = team.find(item => item.id === button.dataset.attendance); person.present = !person.present; renderTeam(); $('#team-status').textContent = person.title + ' marked ' + (person.present ? 'present.' : 'absent.') + ' This change is only in the preview.'; document.querySelector('[data-attendance="' + person.id + '"]').focus({ preventScroll: true }); });
    function renderStamps() {
        const row = $('#stamp-row');
        row.replaceChildren();
        for (let index = 1; index <= 5; index++) {
            const stamp = make('span', 'reward-stamp' + (index <= stamps ? ' collected' : ''), index <= stamps ? '✓' : String(index));
            stamp.setAttribute('aria-hidden', 'true');
            row.append(stamp);
        }
        row.setAttribute('aria-label', stamps + ' of 5 stamps collected');
        $('#stamp-caption').textContent = stamps === 5 ? 'Your example reward is ready.' : stamps + ' of 5 stamps collected';
        $('#award-stamp').disabled = stamps === 5;
        $('#award-stamp').textContent = stamps === 5 ? 'Reward unlocked ✓' : 'Award a stamp +';
        renderJourney();
    }
    scope.listen($('#award-stamp'), 'click', () => { stamps = Math.min(5, stamps + 1); renderStamps(); $('#loyalty-status').textContent = stamps === 5 ? 'Five stamps. A reward unlocked in this demo.' : stamps + ' stamps collected. ' + (5 - stamps) + ' to the example reward.'; });
    scope.listen($('#reset-stamps'), 'click', () => { stamps = 3; renderStamps(); $('#loyalty-status').textContent = 'Example reward: a dessert after five stamps.'; });
    const tools = {
        menus: { number: '01', title: 'Your first impression, on their phone.', description: 'Give guests a menu that belongs to your restaurant, with current dishes, prices and availability.', points: ['QR menus and restaurant templates', 'Photos, videos and uploaded 3D models by plan', 'Custom colours and menu presentation'], module: 'menus', action: 'Try the customer menu ↗' },
        import: { number: '02', title: 'Your existing menu, ready for a draft.', description: 'Bring dishes into your workspace from a menu photograph or spreadsheet, then review them before publishing.', points: ['Menu-photo extraction and draft review', 'CSV import and export', 'Edit names, categories and prices before publishing'] },
        orders: { number: '03', title: 'From the table to the kitchen.', description: 'See incoming orders, move kitchen tickets through preparation, and keep the service team informed.', points: ['Customer orders and order history', 'Kitchen tickets and preparation status', 'Role-scoped service alerts'], module: 'orders', action: 'Try the order workflow ↗' },
        tables: { number: '04', title: 'A table, a visit, a verified guest.', description: 'Manage tables and approve guest phones in person before they place an order.', points: ['Restaurant table management', 'Guest access and phone approval', 'Service visits and table occupancy'] },
        billing: { number: '05', title: 'From a meal to a settled bill.', description: 'Bring billing and payment records into the restaurant workflow, with invoices and daily closing.', points: ['GST profiles, invoices and credit notes', 'Configured merchant payments and refunds', 'Cash closing and financial summaries'], module: 'billing', action: 'Try the billing preview ↗' },
        loyalty: { number: '06', title: 'Give the regulars a reason to return.', description: 'Create a stamp-card program, award stamps for eligible purchases, and manage rewards.', points: ['Custom stamp cards and reward rules', 'Customer membership and progress', 'Reward redemption and activity history'], module: 'loyalty', action: 'Try the loyalty card ↗' },
        team: { number: '07', title: 'Your people, with the right access.', description: 'Keep employee information, attendance and leave alongside role-based restaurant workspaces.', points: ['Employee directory and attendance', 'Leave requests and team records', 'Staff roles and permissions'], module: 'team', action: 'Try the team workspace ↗' },
        inventory: { number: '08', title: 'Know what is available for service.', description: 'Manage stock and dish availability so the menu reflects what the kitchen can serve.', points: ['Stock records and quantities', 'Dish availability controls', 'Low-stock episodes and alerts'] },
        analytics: { number: '09', title: 'A closer look at the restaurant.', description: 'Review menu visits, order activity, popular dishes and payment summaries.', points: ['Menu visits and order trends', 'Popular dishes and ordered value', 'Collected payments and outstanding invoices'] },
        notifications: { number: '10', title: 'The next action reaches the right person.', description: 'Give owners, kitchen staff and servers the alerts relevant to their work.', points: ['Role-scoped alerts and unread history', 'Kitchen, serving and reminder notifications', 'Sound preferences and optional Web Push'] }
    };
    function selectTool(key) { const tool = tools[key]; document.querySelectorAll('[data-tool]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.tool === key))); $('#tool-number').textContent = tool.number; $('#tool-title').textContent = tool.title; $('#tool-description').textContent = tool.description; $('#tool-points').replaceChildren(...tool.points.map(point => make('li', '', point))); const action = $('#tool-try'); action.hidden = !tool.module; if (tool.module) {
        action.dataset.targetModule = tool.module;
        action.textContent = tool.action;
    } }
    document.querySelectorAll('[data-tool]').forEach(button => scope.listen(button, 'click', () => selectTool(button.dataset.tool)));
    scope.listen($('#tool-try'), 'click', event => { selectModule(event.currentTarget.dataset.targetModule, true); window.wiitScrollTo($('#workspace-demo')); });
    scope.listen($('#reset-demo'), 'click', () => { serviceOrders = exampleOrders.map(order => ({ ...order })); orderPhase = 'new'; selectedTable = '04'; billQuantities.paneer = 2; billQuantities.naan = 2; billPreview = false; stamps = 3; team.forEach(person => person.present = person.id !== 'server'); renderService(); renderBill(); renderTeam(); renderStamps(); });
    /* phone-tour:shared-state */
    window.wiitPreviewState = () => ({ restaurant, stamps, billPreview, billQuantities: { ...billQuantities }, cart: Object.fromEntries(cart), dishes: dishes.map(dish => ({ ...dish })), orders: serviceOrders.map(order => ({ ...order, items: [...order.items] })), team: team.map(person => ({ ...person })) });
    /* phone-tour:shared-state:end */
    renderService();
    renderTeam();
    renderStamps();
    selectModule(activeModule);
    renderMenus();
})();

(() => {
    const header = document.querySelector('header.nav');
    const navigation = header.querySelector('.nav-links');
    const menu = document.getElementById('nav-menu-toggle');
    const theme = document.getElementById('hero-theme-toggle');
    const desktopAction = theme.nextElementSibling;
    const mobile = matchMedia('(max-width:600px)');
    let hovering = false;
    let pending = false;
    let previousCompact;
    let previousHidden;
    function update() {
        pending = false;
        const open = header.dataset.menuOpen === 'true';
        const focused = header.contains(document.activeElement);
        const compact = scrollY > 96 && !hovering && !focused && !open;
        const hidden = compact || (mobile.matches && !open);
        // Wheel easing emits many frames; only restyle when header state changes.
        if (compact !== previousCompact) {
            header.dataset.compact = String(compact);
            previousCompact = compact;
        }
        if (hidden !== previousHidden) {
            navigation.inert = hidden;
            navigation.setAttribute('aria-hidden', String(hidden));
            previousHidden = hidden;
        }
    }
    function closeMenu() {
        header.dataset.menuOpen = 'false';
        menu.setAttribute('aria-expanded', 'false');
        menu.setAttribute('aria-label', 'Open navigation');
        update();
    }
    function positionControls() {
        // Keep one theme control and match the tab order to the mobile header.
        if (mobile.matches) {
            header.append(menu, navigation);
            navigation.append(theme);
        }
        else if (theme.parentElement === navigation) {
            desktopAction.before(navigation, menu, theme);
        }
        closeMenu();
    }
    scope.listen(window, 'scroll', () => {
        if (!pending) {
            pending = true;
            requestAnimationFrame(update);
        }
    }, { passive: true });
    scope.listen(header, 'pointerenter', event => { if (event.pointerType === 'mouse') {
        hovering = true;
        update();
    } });
    scope.listen(header, 'pointerleave', () => { hovering = false; update(); });
    scope.listen(header, 'focusin', update);
    scope.listen(header, 'focusout', () => requestAnimationFrame(update));
    scope.listen(menu, 'click', () => {
        const open = header.dataset.menuOpen !== 'true';
        header.dataset.menuOpen = String(open);
        menu.setAttribute('aria-expanded', String(open));
        menu.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
        update();
    });
    scope.listen(header, 'keydown', event => {
        if (event.key === 'Escape' && header.dataset.menuOpen === 'true') {
            closeMenu();
            menu.focus();
        }
    });
    scope.listen(navigation, 'click', event => { if (event.target.closest('a'))
        closeMenu(); });
    scope.listen(document, 'pointerdown', event => { if (!header.contains(event.target))
        closeMenu(); });
    scope.listen(mobile, 'change', positionControls);
    const labelTheme = () => theme.setAttribute('aria-label', document.documentElement.dataset.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    scope.listen(theme, 'click', labelTheme);
    labelTheme();
    positionControls();
})();

(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    // Let the browser handle wheel, touch, and keyboard scrolling on its compositor.
    // No wheel interception, perpetual animation loop, or second scroll position.
    document.documentElement.dataset.scrollMotion = 'native';
    window.wiitScrollTo = (node, { block = 'start' } = {}) => {
        if (!node)
            return;
        node.scrollIntoView({ behavior: reduced.matches ? 'instant' : 'smooth', block });
    };
})();

(() => {
    const root = document.getElementById('appearance');
    if (!root?.classList.contains('phone-tour'))
        return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const keys = ['menus', 'loyalty', 'pos', 'analytics', 'kitchen', 'team'];
    const words = ['MENU', 'LOYALTY', 'BILLING', 'ANALYTICS', 'KITCHEN', 'TEAM'];
    const labels = ['Your menu', 'Your stamp card', 'Billing and POS', 'Your analytics', 'Your kitchen', 'Your team'];
    const picker = root.querySelector('#phone-feature-select');
    const stage = root.querySelector('.phone-tour-stage');
    const viewport = root.querySelector('.phone-viewport');
    const customizer = document.getElementById('phone-tour-customizer');
    const status = document.getElementById('phone-tour-status');
    const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value / 100).replace(/\.00$/, '');
    const text = (selector, value) => { const node = root.querySelector(selector); if (node && node.textContent !== String(value))
        node.textContent = value; };
    let current = 0, inView = false, manualSelection = false, scrollFrame = 0, stateFrame = 0, start = 0, travel = 1, lastStampCount = null;
    function select(index, announce = false) {
        index = Math.max(0, Math.min(keys.length - 1, index));
        if (current === index && root.dataset.phoneFeature === keys[index])
            return;
        const previousPanel = root.querySelector('[data-phone-panel="' + keys[current] + '"]');
        const moveFocus = previousPanel?.contains(document.activeElement);
        current = index;
        root.dataset.phoneFeature = keys[index];
        text('#phone-tour-word', words[index]);
        picker.value = keys[index];
        root.querySelectorAll('[data-phone-panel]').forEach(panel => { panel.hidden = panel.dataset.phonePanel !== keys[index]; panel.inert = panel.hidden; });
        root.querySelectorAll('[data-tour-copy]').forEach(copy => copy.hidden = copy.dataset.tourCopy !== keys[index]);
        root.querySelectorAll('[data-tour-context]').forEach(context => context.hidden = context.dataset.tourContext !== keys[index]);
        root.querySelectorAll('[data-tour-go]').forEach(button => button.setAttribute('aria-current', String(button.dataset.tourGo === keys[index])));
        viewport.scrollTop = 0;
        if (moveFocus)
            stage.focus({ preventScroll: true });
        if (announce)
            status.textContent = labels[index] + ' preview selected.';
    }
    function measure() {
        start = root.getBoundingClientRect().top + scrollY;
        travel = Math.max(1, root.offsetHeight - root.querySelector('.phone-tour-pin').offsetHeight);
    }
    function updateFromScroll() {
        scrollFrame = 0;
        if (!inView || manualSelection || root.dataset.tourMode !== 'scroll' || customizer.open)
            return;
        // Earlier demo panels can change height. Read the section's current position,
        // so native scroll anchoring cannot turn a ticket update into a chapter jump.
        const progress = Math.max(0, Math.min(1, -root.getBoundingClientRect().top / travel));
        select(Math.min(keys.length - 1, Math.floor(progress * keys.length)));
    }
    function queueScroll() { if (inView && !scrollFrame)
        scrollFrame = requestAnimationFrame(updateFromScroll); }
    function syncMode() {
        root.dataset.tourMode = reduced.matches || innerHeight < 650 ? 'tabs' : 'scroll';
        root.classList.add('phone-tour-ready');
        measure();
        if (root.dataset.tourMode === 'scroll')
            updateFromScroll();
    }
    function goTo(index, focus = false) {
        // Keep an explicitly selected screen while the browser brings its controls
        // into view. The next intentional scroll resumes the chapter tour.
        manualSelection = true;
        select(index, true);
        if (focus)
            stage.focus({ preventScroll: true });
        if (root.dataset.tourMode === 'scroll') {
            measure();
            // A small inset keeps rounding at a chapter boundary from selecting the previous screen.
            scrollTo({ top: start + (index === 0 ? 0 : (index + .08) / keys.length * travel), behavior: 'instant' });
        }
    }
    scope.listen(picker, 'change', () => goTo(keys.indexOf(picker.value)));
    scope.listen(stage, 'keydown', event => {
        if (event.target.closest('input,textarea,select,[contenteditable="true"]'))
            return;
        let next;
        if (event.key === 'ArrowRight')
            next = (current + 1) % keys.length;
        if (event.key === 'ArrowLeft')
            next = (current + keys.length - 1) % keys.length;
        if (event.key === 'Home' && event.target === stage)
            next = 0;
        if (event.key === 'End' && event.target === stage)
            next = keys.length - 1;
        if (next !== undefined) {
            event.preventDefault();
            goTo(next, true);
        }
    });
    root.querySelectorAll('[data-tour-go]').forEach(button => scope.listen(button, 'click', () => goTo(keys.indexOf(button.dataset.tourGo))));
    scope.listen(root.querySelector('.phone-device'), 'focusin', () => { manualSelection = true; });
    const resumeScrollTour = () => { manualSelection = false; };
    scope.listen(window, 'wheel', resumeScrollTour, { passive: true });
    scope.listen(window, 'touchmove', resumeScrollTour, { passive: true });
    scope.listen(window, 'keydown', event => {
        if (['PageDown', 'PageUp'].includes(event.key) ||
            ['ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(event.key) && !event.target.closest('button,input,textarea,select,[role="tab"]'))
            resumeScrollTour();
    });
    scope.listen(document, 'pointerdown', event => {
        if (!event.target.closest('.phone-device,.phone-tour-stage,.tour-feature-picker'))
            resumeScrollTour();
    }, { passive: true });
    root.querySelectorAll('#open-tour-customizer,[data-tour-customize]').forEach(button => scope.listen(button, 'click', () => customizer.showModal()));
    scope.listen(customizer, 'click', event => {
        if (event.target !== customizer)
            return;
        const bounds = customizer.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)
            customizer.close();
    });
    function renderState() {
        stateFrame = 0;
        const state = window.wiitPreviewState?.();
        if (!state)
            return;
        root.querySelectorAll('[data-tour-restaurant]').forEach(node => { if (node.textContent !== state.restaurant)
            node.textContent = state.restaurant; });
        root.querySelectorAll('#tour-phone-stamps>span').forEach((stamp, index) => {
            stamp.classList.toggle('collected', index < state.stamps);
            if (lastStampCount !== null && state.stamps > lastStampCount && index === state.stamps - 1 && !reduced.matches && root.dataset.phoneFeature === 'loyalty')
                (stamp.querySelector('.reward-stamp-seal') || stamp).animate([{ transform: 'scale(.7) rotate(-14deg)', opacity: .4 }, { transform: 'scale(1.1) rotate(2deg)', opacity: 1, offset: .7 }, { transform: 'scale(1) rotate(0)', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
        });
        root.querySelector('.tour-reward-card').dataset.rewardReady = String(state.stamps === 5);
        text('.reward-card-perk>b', state.stamps === 5 ? 'Your dessert is waiting.' : 'Your fifth stamp is a treat.');
        lastStampCount = state.stamps;
        root.querySelector('#tour-phone-stamps').setAttribute('aria-label', state.stamps + ' of 5 stamps collected');
        text('#tour-reward-progress', state.stamps === 5 ? 'Your reward is ready.' : state.stamps + ' of 5 stamps');
        const award = root.querySelector('[data-tour-action="stamp"]');
        award.disabled = state.stamps === 5;
        award.textContent = state.stamps === 5 ? 'Reward unlocked' : 'Add a stamp';
        let total = 0;
        root.querySelectorAll('[data-tour-dish]').forEach(row => {
            const dish = state.dishes.find(item => item.id === row.dataset.tourDish);
            if (!dish)
                return;
            const quantity = state.billQuantities[dish.id] || 0;
            total += quantity * dish.price;
            row.querySelector('[data-tour-dish-name]').textContent = dish.name;
            row.querySelector('[data-tour-dish-unit]').textContent = money(dish.price) + ' each';
            row.querySelector('[data-tour-quantity]').textContent = quantity;
            row.querySelector('[data-tour-dish-amount]').textContent = money(quantity * dish.price);
            row.querySelector('[data-delta="-1"]').disabled = quantity === 0;
            row.querySelector('[data-delta="1"]').disabled = quantity === 20;
        });
        text('#tour-bill-total', money(total));
        text('#tour-context-total', money(total));
        text('#tour-bill-stage', state.billPreview ? 'Bill preview' : 'Draft bill');
        const previewBill = root.querySelector('[data-tour-action="bill-preview"]');
        previewBill.disabled = total === 0;
        previewBill.textContent = state.billPreview ? 'Return to draft' : 'Preview this bill';
        text('#tour-phone-bill-note', state.billPreview ? 'Preview ready. No payment is taken.' : 'A demo bill. No invoice or payment is issued.');
        const orderValue = state.orders.reduce((sum, order) => sum + order.total, 0);
        text('#tour-report-value', money(orderValue));
        text('#tour-report-tickets', state.orders.length);
        text('#tour-report-average', money(state.orders.length ? Math.round(orderValue / state.orders.length) : 0));
        const order = state.orders.find(ticket => ticket.phase !== 'served');
        ['new', 'preparing', 'ready'].forEach(phase => text('[data-tour-phase-count="' + phase + '"]', state.orders.filter(ticket => ticket.phase === phase).length));
        const advance = root.querySelector('[data-tour-action="advance-order"]');
        advance.disabled = !order;
        if (order) {
            text('#tour-ticket-id', 'Order #' + order.id);
            text('#tour-ticket-table', 'Table ' + order.table);
            text('#tour-ticket-phase', { new: 'New', preparing: 'Preparing', ready: 'Ready' }[order.phase]);
            const items = root.querySelector('#tour-ticket-items');
            if (items.dataset.ticket !== JSON.stringify(order.items)) {
                items.replaceChildren(...order.items.map(line => { const p = document.createElement('p'); p.textContent = line; return p; }));
                items.dataset.ticket = JSON.stringify(order.items);
            }
            text('#tour-ticket-total', money(order.total));
            advance.textContent = { new: 'Start preparing', preparing: 'Mark ready', ready: 'Mark served' }[order.phase];
        }
        else {
            text('#tour-ticket-id', 'All caught up.');
            text('#tour-ticket-table', 'Every example ticket is served.');
            text('#tour-ticket-phase', 'Complete');
            text('#tour-ticket-items', 'Your kitchen is ready for the next order.');
            delete root.querySelector('#tour-ticket-items').dataset.ticket;
            text('#tour-ticket-total', money(0));
            advance.textContent = 'All tickets served';
        }
        text('#tour-team-count', state.team.filter(person => person.present).length + ' of ' + state.team.length);
        state.team.forEach(person => {
            const button = root.querySelector('[data-tour-person="' + person.id + '"] button');
            if (!button)
                return;
            button.textContent = person.present ? 'Present' : 'Check in';
            button.setAttribute('aria-pressed', String(person.present));
            button.setAttribute('aria-label', (person.present ? 'Mark absent in phone: ' : 'Check in from phone: ') + person.title);
        });
    }
    function queueState() { if (!stateFrame)
        stateFrame = requestAnimationFrame(renderState); }
    scope.listen(root, 'click', event => {
        const button = event.target.closest('[data-tour-action]');
        if (!button || button.disabled)
            return;
        const action = button.dataset.tourAction;
        const trigger = selector => document.querySelector(selector)?.click();
        if (action === 'stamp')
            trigger('#award-stamp');
        if (action === 'reset-stamps')
            trigger('#reset-stamps');
        if (action === 'bill')
            trigger('[data-bill-item="' + button.dataset.dish + '"][data-bill-delta="' + button.dataset.delta + '"]');
        if (action === 'bill-preview')
            trigger('#preview-bill');
        if (action === 'attendance')
            trigger('[data-attendance="' + button.dataset.person + '"]');
        if (action === 'advance-order') {
            const order = window.wiitPreviewState?.().orders.find(ticket => ticket.phase !== 'served');
            if (order) {
                trigger('[data-floor-table="' + order.table + '"]');
                trigger('[data-advance-order="' + order.id + '"]');
            }
        }
        renderState();
        if (!button.disabled)
            button.focus({ preventScroll: true });
        status.textContent = 'The example restaurant and phone preview have been updated.';
    });
    root.querySelectorAll('[data-tour-workspace]').forEach(link => scope.listen(link, 'click', () => document.querySelector('[data-module="' + link.dataset.tourWorkspace + '"]')?.click()));
    root.querySelectorAll('[data-tour-tool]').forEach(link => scope.listen(link, 'click', () => {
        const button = [...document.querySelectorAll('[data-tool]')].find(item => /report|analytic/i.test(item.textContent));
        button?.click();
    }));
    const stateObserver = new MutationObserver(queueState);
    ['#workspace-demo', '.workbench'].forEach(selector => { const node = document.querySelector(selector); if (node)
        stateObserver.observe(node, { subtree: true, childList: true, characterData: true }); });
    const visibilityObserver = new IntersectionObserver(entries => { inView = entries[0].isIntersecting; if (inView) {
        measure();
        queueScroll();
    } }, { rootMargin: '100px 0px' });
    visibilityObserver.observe(root);
    scope.listen(window, 'scroll', queueScroll, { passive: true });
    scope.listen(window, 'resize', syncMode);
    scope.listen(window, 'load', () => { measure(); queueScroll(); }, { once: true });
    scope.listen(reduced, 'change', syncMode);
    document.fonts?.ready.then(() => { measure(); queueScroll(); });
    syncMode();
    renderState();
    root.querySelectorAll('[data-phone-panel]').forEach(panel => panel.inert = panel.hidden);
    root.querySelector('[data-tour-go="menus"]').setAttribute('aria-current', 'true');
})();

(() => {
    // Local integration hook only: no network calls, cookies or visitor/form values.
    const emit = (action, element) => dispatchEvent(new CustomEvent('wiit:engagement', {
        detail: { action, placement: element.closest('main>section')?.id || (element.closest('header') ? 'navigation' : 'footer') }
    }));
    scope.listen(document, 'click', event => {
        const link = event.target.closest('a[href]');
        if (link) {
            const href = link.getAttribute('href');
            const action = link.dataset.engagement || (href.startsWith('pricing.html') ? 'view_pricing' : href.startsWith('contact.html') ? 'contact_team' : href === '#playground' ? 'try_demo' : href === '#workspace' || href === '#workspace-demo' ? 'explore_workspace' : null);
            if (action)
                emit(action, link);
        }
        const tab = event.target.closest('[data-module]');
        if (tab)
            emit('explore_' + tab.dataset.module, tab);
    });
    scope.listen(document.getElementById('editor'), 'submit', () => queueMicrotask(() => {
        const form = document.getElementById('editor');
        if (!form.querySelector('[aria-invalid=true]'))
            emit('menu_saved', form);
    }));
})();

(() => {
    const root = document.documentElement;
    const button = document.getElementById('hero-theme-toggle');
    const themeColor = document.querySelector('meta[name="theme-color"]');
    const storageKey = 'wiit-home-theme';
    function applyTheme(theme, persist = false) {
        const dark = theme === 'dark';
        root.dataset.theme = dark ? 'dark' : 'light';
        // Keep the existing hero hooks compatible with the whole-page theme.
        document.body.dataset.heroTheme = root.dataset.theme;
        button.setAttribute('aria-pressed', String(dark));
        button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
        button.title = button.getAttribute('aria-label');
        button.querySelector('span').textContent = dark ? 'Light mode' : 'Dark mode';
        themeColor?.setAttribute('content', dark ? '#0c1523' : '#eef4fd');
        if (persist) {
            try {
                localStorage.setItem(storageKey, root.dataset.theme);
            }
            catch { }
        }
    }
    scope.listen(button, 'click', () => applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true));
    scope.listen(window, 'storage', event => {
        if (event.key === storageKey || event.key === null)
            applyTheme(event.newValue === 'light' ? 'light' : 'dark');
    });
    applyTheme(root.dataset.theme || 'dark');
})();

(() => {
    const preview = document.querySelector('#demo-phone-preview[data-ios-design="26"]');
    if (!preview)
        return;
    const device = preview.querySelector('.demo-phone');
    // Windows WebKit exposes an Apple system alias without SF or native weights.
    // Resolve to the embedded fallback there; actual Apple devices keep system SF.
    if (!/Mac|iPhone|iPad|iPod/.test(navigator.platform))
        device.style.setProperty('--ios-font', 'Inter, "Helvetica Neue", sans-serif');
    const stage = preview.querySelector('.ios-device-stage');
    const screen = device.querySelector('.phone-glass');
    const viewport = device.querySelector('.phone-viewport');
    const input = device.querySelector('#ios-menu-search');
    const clearSearch = device.querySelector('#ios-search-clear');
    const content = device.querySelector('#category-content');
    const tabs = device.querySelector('.menu-tabs');
    const feedback = device.querySelector('#ios-search-feedback');
    const empty = device.querySelector('.ios-menu-empty');
    const heading = device.querySelector('.ios-category-label');
    const dishCount = device.querySelector('.ios-dish-count');
    const order = device.querySelector('.order-bar');
    const review = device.querySelector('#review-order');
    const cartStatus = device.querySelector('#cart-status');
    const dock = device.querySelector('.ios-order-dock');
    const orderIcon = dock.querySelector('.ios-order-icon');
    const orderQuantity = dock.querySelector('.ios-order-quantity');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const dialog = document.querySelector('.order-dialog');
    const scrim = device.querySelector('.ios-sheet-scrim');
    const defaultReceiptHost = { device, stage, screen, scrim, trigger: review };
    let receiptHost = defaultReceiptHost, requestedReceiptHost = null;
    let lastTotal = '', lastCount = 0;
    const quantities = new Map();
    const prices = new Map();
    const label = review.querySelector('span');
    label.classList.add('ios-order-label');
    label.textContent = 'View order';
    review.prepend(orderIcon, orderQuantity);
    dock.append(order);
    cartStatus.classList.add('sr-only');
    dock.append(cartStatus);
    device.querySelector('#order-count').classList.add('sr-only');
    // Use the native dialog and the original receipt logic. Its top-layer position
    // follows the display, retaining browser focus trapping, Escape and focus return.
    dialog.classList.add('ios-order-sheet');
    screen.append(dialog);
    const grabber = document.createElement('div');
    grabber.className = 'ios-sheet-grabber';
    grabber.setAttribute('aria-hidden', 'true');
    dialog.prepend(grabber);
    dialog.querySelector('#order-dialog-title').textContent = 'Your order';
    dialog.querySelector('#continue-browsing').textContent = 'Continue browsing';
    const nativeShow = dialog.showModal.bind(dialog);
    const nativeClose = dialog.close.bind(dialog);
    scope.listen(review, 'click', () => {
        receiptHost = requestedReceiptHost || defaultReceiptHost;
        requestedReceiptHost = null;
        receiptHost.screen.append(dialog);
    }, { capture: true });
    let dismissTimer;
    function positionSheet() {
        if (!dialog.open)
            return;
        const bounds = receiptHost.screen.getBoundingClientRect();
        const scale = bounds.width / 393;
        dialog.style.setProperty('--sheet-scale', String(scale));
        dialog.style.setProperty('--sheet-left', bounds.left + 'px');
        dialog.style.setProperty('--sheet-top', (bounds.bottom - dialog.offsetHeight * scale) + 'px');
    }
    dialog.showModal = () => {
        if (dialog.open)
            return;
        const bounds = receiptHost.stage.getBoundingClientRect();
        if (bounds.top < 8 || bounds.bottom > innerHeight - 8)
            receiptHost.stage.scrollIntoView({ block: 'center', behavior: 'instant' });
        clearTimeout(dismissTimer);
        dialog.classList.remove('is-dismissing');
        nativeShow();
        receiptHost.scrim.hidden = false;
        positionSheet();
    };
    dialog.close = returnValue => {
        if (!dialog.open || dialog.classList.contains('is-dismissing'))
            return;
        const finish = () => { nativeClose(returnValue); receiptHost.scrim.hidden = true; dialog.classList.remove('is-dismissing'); receiptHost.trigger.focus({ preventScroll: true }); };
        if (reducedMotion.matches)
            finish();
        else {
            dialog.classList.add('is-dismissing');
            dismissTimer = setTimeout(finish, 180);
        }
    };
    scope.listen(dialog, 'cancel', event => { event.preventDefault(); dialog.close(); });
    scope.listen(dialog, 'close', () => { clearTimeout(dismissTimer); receiptHost.scrim.hidden = true; dialog.classList.remove('is-dismissing'); receiptHost.trigger.focus({ preventScroll: true }); });
    function mountNativeDevice(nativeDevice, nativeStage) {
        if (!/Mac|iPhone|iPad|iPod/.test(navigator.platform))
            nativeDevice.style.setProperty('--ios-font', 'Inter, "Helvetica Neue", sans-serif');
        const scale = () => {
            nativeDevice.style.setProperty('--device-scale', String(nativeStage.getBoundingClientRect().width / 415));
            positionSheet();
        };
        new ResizeObserver(scale).observe(nativeStage);
        scope.listen(window, 'resize', scale, { passive: true });
        scale();
    }
    new ResizeObserver(positionSheet).observe(dialog);
    scope.listen(window, 'scroll', positionSheet, { passive: true });
    mountNativeDevice(device, stage);
    window.wiitNativePhone = {
        mount: mountNativeDevice,
        openReceipt(nativeDevice, nativeStage, trigger) {
            requestedReceiptHost = { device: nativeDevice, stage: nativeStage, trigger, screen: nativeDevice.querySelector('.phone-glass'), scrim: nativeDevice.querySelector('.ios-sheet-scrim') };
            review.click();
        }
    };
    function animateChange(element) {
        if (!reducedMotion.matches && element?.animate)
            element.animate([{ opacity: .35, transform: 'translateY(3px) scale(.97)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }], { duration: 210, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
    function syncOrder() {
        const text = device.querySelector('#order-count').textContent;
        const count = Number.parseInt(text, 10) || 0;
        const total = device.querySelector('#order-total');
        if (orderQuantity.textContent !== String(count))
            orderQuantity.textContent = String(count);
        orderQuantity.hidden = !count;
        orderIcon.hidden = Boolean(count);
        review.setAttribute('aria-label', count ? 'View order, ' + count + ' ' + (count === 1 ? 'item' : 'items') + ', ' + total.textContent : 'Your order is empty');
        dock.dataset.populated = String(count > 0);
        if (lastTotal && total.textContent !== lastTotal)
            animateChange(total);
        if (count !== lastCount)
            animateChange(orderQuantity);
        lastTotal = total.textContent;
        lastCount = count;
    }
    function syncItems() {
        content.querySelectorAll('.guest-item').forEach(item => {
            const action = item.querySelector('[data-cart-action]');
            if (!action)
                return;
            const id = action.dataset.item;
            const quantity = Number(item.querySelector('.quantity output')?.textContent) || 0;
            if (quantities.has(id) && quantity !== quantities.get(id))
                animateChange(item.querySelector('.dish-actions'));
            quantities.set(id, quantity);
            const price = item.querySelector('.dish-price');
            if (prices.has(id) && price.textContent !== prices.get(id))
                animateChange(price);
            prices.set(id, price.textContent);
        });
    }
    function filterMenu() {
        const query = input.value.trim().toLocaleLowerCase();
        const buttons = [...tabs.querySelectorAll('[data-category]')];
        const active = buttons.find(button => button.getAttribute('aria-selected') === 'true');
        tabs.style.setProperty('--segment-index', String(Math.max(0, buttons.indexOf(active))));
        let matches = 0;
        content.querySelectorAll('[data-category-panel]').forEach(panel => {
            let panelMatches = 0;
            panel.querySelectorAll('.guest-item').forEach(item => {
                const text = [item.querySelector('h3')?.textContent, item.querySelector('p')?.textContent].join(' ').toLocaleLowerCase();
                item.hidden = Boolean(query) && !text.includes(query);
                if (!item.hidden)
                    panelMatches++;
            });
            panel.hidden = query ? !panelMatches : panel.dataset.categoryPanel !== active?.dataset.category;
            if (!panel.hidden)
                matches += panelMatches;
        });
        clearSearch.hidden = !input.value;
        empty.hidden = !query || matches !== 0;
        feedback.hidden = !query;
        const message = matches + (matches === 1 ? ' dish found' : ' dishes found');
        if (feedback.textContent !== message)
            feedback.textContent = message;
        heading.textContent = query ? 'Search results' : active?.textContent || 'Menu';
        dishCount.textContent = matches + (matches === 1 ? ' dish' : ' dishes');
        if (query) {
            content.setAttribute('aria-label', 'Menu search results');
            content.removeAttribute('aria-labelledby');
        }
        else {
            content.removeAttribute('aria-label');
            if (active)
                content.setAttribute('aria-labelledby', active.id);
        }
    }
    function resetSearch(focus = false) { input.value = ''; filterMenu(); if (focus)
        input.focus({ preventScroll: true }); }
    scope.listen(input, 'input', filterMenu);
    scope.listen(input, 'keydown', event => { if (event.key === 'Escape')
        resetSearch(); });
    scope.listen(device.querySelector('#ios-clear-search'), 'click', () => resetSearch(true));
    scope.listen(clearSearch, 'click', () => resetSearch(true));
    scope.listen(tabs, 'click', event => { if (event.target.closest('[data-category]'))
        resetSearch(); });
    scope.listen(tabs, 'keydown', event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
        resetSearch(); });
    scope.listen(document.querySelector('#reset-demo'), 'click', () => { resetSearch(); viewport.scrollTop = 0; });
    new MutationObserver(() => { filterMenu(); syncItems(); }).observe(content, { childList: true, subtree: true });
    new MutationObserver(syncOrder).observe(order, { childList: true, subtree: true });
    filterMenu();
    syncItems();
    syncOrder();
})();

(() => {
    const root = document.querySelector('#appearance');
    const device = root?.querySelector('.tour-native-phone');
    if (!device || !window.wiitNativePhone)
        return;
    const stage = device.closest('.ios-device-stage');
    window.wiitNativePhone.mount(device, stage);
    const input = device.querySelector('#pocket-menu-search');
    const tabs = device.querySelector('.menu-tabs');
    const content = device.querySelector('#pocket-menu-content');
    const heading = device.querySelector('.ios-category-label');
    const count = device.querySelector('.ios-dish-count');
    const empty = device.querySelector('[data-pocket-empty]');
    const dock = device.querySelector('.pocket-order-dock');
    const review = device.querySelector('#pocket-review-order');
    const quantityBadge = review.querySelector('.ios-order-quantity');
    const orderIcon = review.querySelector('.ios-order-icon');
    const totalLabel = review.querySelector('.ios-order-total');
    const clearOrder = device.querySelector('[data-pocket-clear-order]');
    const menuStatus = device.querySelector('[data-pocket-menu-status]');
    const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value / 100).replace(/\.00$/, '');
    const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls)
        el.className = cls; if (text !== undefined)
        el.textContent = text; return el; };
    let category = 'mains', signature = '', frame = 0;
    let previousTotal = '';
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    function itemView(dish, quantity) {
        const item = make('div', 'guest-item' + (dish.image ? '' : ' has-no-photo'));
        item.dataset.pocketDish = dish.id;
        if (dish.image) {
            const image = make('img');
            image.src = dish.image;
            image.alt = dish.name;
            image.width = 100;
            image.height = 110;
            item.append(image);
        }
        const details = make('div'), headline = make('div', 'dish-topline');
        headline.append(make('h3', '', dish.name), make('span', 'dish-price', money(dish.price)));
        details.append(headline, make('p', '', dish.description));
        if (!dish.available)
            details.append(make('span', 'sold-out', 'Unavailable today'));
        const actions = make('div', 'dish-actions');
        const button = (action, text, label) => { const control = make('button', '', text); control.type = 'button'; control.dataset.pocketCart = action; control.dataset.pocketItem = dish.id; control.setAttribute('aria-label', label); return control; };
        if (quantity) {
            const stepper = make('div', 'quantity');
            stepper.setAttribute('role', 'group');
            stepper.setAttribute('aria-label', dish.name + ' quantity in pocket menu');
            const decrease = button('remove', '−', 'Remove one ' + dish.name + ' from pocket order');
            const increase = button('add', '+', 'Add one ' + dish.name + ' to pocket order');
            increase.disabled = quantity >= 20;
            const amount = make('output', '', String(quantity));
            amount.setAttribute('aria-label', 'Pocket order quantity of ' + dish.name);
            stepper.append(decrease, amount, increase);
            actions.append(stepper);
        }
        else {
            const add = button('add', dish.available ? 'Add +' : 'Unavailable', 'Add ' + dish.name + ' to pocket order');
            add.className = 'add-dish';
            add.disabled = !dish.available;
            actions.append(add);
        }
        details.append(actions);
        item.append(details);
        return item;
    }
    function syncFeature() {
        const key = root.dataset.phoneFeature;
        dock.hidden = key !== 'menus';
        device.querySelector('.tour-phone-app-nav').hidden = key === 'menus';
        device.querySelector('.pocket-customize').hidden = key !== 'menus';
        const badge = device.querySelector('.pocket-feature-badge');
        badge.hidden = key === 'menus';
        badge.textContent = ({ loyalty: 'Rewards', pos: 'Billing & POS', analytics: 'Reports', kitchen: 'Kitchen', team: 'Team' })[key] || 'Menu';
    }
    function renderMenu(force = false) {
        frame = 0;
        const state = window.wiitPreviewState?.();
        if (!state)
            return;
        const snapshot = JSON.stringify({ restaurant: state.restaurant, dishes: state.dishes, cart: state.cart });
        if (!force && signature === snapshot)
            return;
        signature = snapshot;
        const cart = state.cart || {};
        const query = input.value.trim().toLocaleLowerCase();
        const buttons = [...tabs.querySelectorAll('[data-pocket-category]')];
        buttons.forEach(button => { const selected = button.dataset.pocketCategory === category; button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1; });
        tabs.style.setProperty('--segment-index', String(buttons.findIndex(button => button.dataset.pocketCategory === category)));
        const visible = state.dishes.filter(dish => query ? (dish.name + ' ' + dish.description).toLocaleLowerCase().includes(query) : dish.category === category);
        content.replaceChildren(...visible.map(dish => itemView(dish, cart[dish.id] || 0)));
        heading.textContent = query ? 'Search results' : category[0].toUpperCase() + category.slice(1);
        count.textContent = visible.length + (visible.length === 1 ? ' dish' : ' dishes');
        device.querySelector('.ios-search [data-pocket-clear-search]').hidden = !input.value;
        empty.hidden = visible.length !== 0;
        if (query) {
            content.removeAttribute('aria-labelledby');
            content.setAttribute('aria-label', 'Pocket menu search results');
        }
        else {
            content.removeAttribute('aria-label');
            content.setAttribute('aria-labelledby', 'pocket-tab-' + category);
        }
        menuStatus.textContent = query ? visible.length + (visible.length === 1 ? ' dish found' : ' dishes found') : '';
        const total = state.dishes.reduce((sum, dish) => sum + (cart[dish.id] || 0) * dish.price, 0);
        const amount = Object.values(cart).reduce((sum, value) => sum + value, 0);
        review.disabled = !amount;
        quantityBadge.hidden = !amount;
        orderIcon.hidden = Boolean(amount);
        quantityBadge.textContent = String(amount);
        totalLabel.textContent = money(total);
        clearOrder.hidden = !amount;
        review.setAttribute('aria-label', amount ? 'View pocket order, ' + amount + ' items, ' + money(total) : 'Your pocket order is empty');
        if (previousTotal && previousTotal !== totalLabel.textContent && !reduced.matches)
            totalLabel.animate([{ opacity: .3, translate: '0 3px' }, { opacity: 1, translate: '0 0' }], { duration: 200, easing: 'ease-out' });
        previousTotal = totalLabel.textContent;
    }
    const clearSearch = () => { input.value = ''; renderMenu(true); input.focus({ preventScroll: true }); };
    scope.listen(input, 'input', () => renderMenu(true));
    scope.listen(input, 'keydown', event => { if (event.key === 'Escape')
        clearSearch(); });
    device.querySelectorAll('[data-pocket-clear-search]').forEach(button => scope.listen(button, 'click', clearSearch));
    scope.listen(tabs, 'click', event => { const tab = event.target.closest('[data-pocket-category]'); if (!tab)
        return; category = tab.dataset.pocketCategory; input.value = ''; renderMenu(true); });
    scope.listen(tabs, 'keydown', event => {
        const keys = ['mains', 'breads', 'drinks'];
        let next;
        if (event.key === 'ArrowRight')
            next = (keys.indexOf(category) + 1) % 3;
        if (event.key === 'ArrowLeft')
            next = (keys.indexOf(category) + 2) % 3;
        if (event.key === 'Home')
            next = 0;
        if (event.key === 'End')
            next = 2;
        if (next === undefined)
            return;
        event.preventDefault();
        event.stopPropagation();
        category = keys[next];
        input.value = '';
        renderMenu(true);
        tabs.querySelector('[data-pocket-category="' + category + '"]').focus({ preventScroll: true });
    });
    scope.listen(content, 'click', event => {
        const button = event.target.closest('[data-pocket-cart]');
        if (!button || button.disabled)
            return;
        const id = button.dataset.pocketItem, action = button.dataset.pocketCart;
        document.getElementById('cart-' + action + '-' + id)?.click();
        renderMenu(true);
        const focus = content.querySelector('[data-pocket-item="' + id + '"][data-pocket-cart="' + action + '"]') || content.querySelector('[data-pocket-item="' + id + '"]');
        focus?.focus({ preventScroll: true });
        device.querySelector('[data-pocket-cart-status]').textContent = 'Your order has been updated. ' + totalLabel.textContent + '.';
    });
    scope.listen(clearOrder, 'click', () => { document.getElementById('clear-order').click(); renderMenu(true); input.focus({ preventScroll: true }); });
    scope.listen(review, 'click', () => window.wiitNativePhone.openReceipt(device, stage, review));
    const queueState = () => { if (!frame)
        frame = requestAnimationFrame(() => renderMenu()); };
    const observer = new MutationObserver(queueState);
    ['.workbench', '#workspace-demo'].forEach(selector => { const node = document.querySelector(selector); if (node)
        observer.observe(node, { childList: true, subtree: true, characterData: true }); });
    new MutationObserver(syncFeature).observe(root, { attributes: true, attributeFilter: ['data-phone-feature'] });
    scope.listen(document.getElementById('reset-demo'), 'click', () => { category = 'mains'; input.value = ''; renderMenu(true); });
    syncFeature();
    renderMenu(true);
})();

}
