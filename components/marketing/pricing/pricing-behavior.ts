// @ts-nocheck
// Generated original plan dialogs, chef reactions and navigation.
export function initializePricing(scope){
const {document,setTimeout,clearTimeout,requestAnimationFrame,cancelAnimationFrame}=scope;
(() => {
    const reduced = matchMedia('(prefers-reduced-motion:reduce)');
    const pointer = matchMedia('(hover:hover) and (pointer:fine)');
    const cards = [...document.querySelectorAll('[data-plan]')];
    const reactions = { free: '50% 0%', standard: '100% 50%', premium: '50% 50%' };
    let activeCard = null, activeMode = null, timer = 0, frame = 0;
    function closeChef() {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        frame = 0;
        cards.forEach(card => {
            card.querySelector('.chef').setAttribute('aria-expanded', 'false');
            card.querySelector('.chef').classList.remove('is-reacting');
            card.querySelector('.chef-image').style.backgroundPosition = '50% 50%';
            card.querySelector('.chef-message').setAttribute('aria-hidden', 'true');
        });
        activeCard = activeMode = null;
    }
    function showChef(card, mode) {
        if (activeCard === card) {
            activeMode = mode;
            return;
        }
        closeChef();
        activeCard = card;
        activeMode = mode;
        const chef = card.querySelector('.chef');
        const image = card.querySelector('.chef-image');
        chef.setAttribute('aria-expanded', 'true');
        card.querySelector('.chef-message').setAttribute('aria-hidden', 'false');
        chef.classList.add('is-reacting');
        image.style.backgroundPosition = reactions[card.dataset.plan];
        timer = setTimeout(() => {
            chef.classList.remove('is-reacting');
            image.style.backgroundPosition = '50% 50%';
        }, reduced.matches ? 0 : 550);
    }
    cards.forEach(card => {
        const chef = card.querySelector('.chef');
        scope.listen(card, 'pointerenter', event => {
            if (event.pointerType === 'mouse' && pointer.matches && !reduced.matches && activeMode !== 'click')
                showChef(card, 'pointer');
        });
        scope.listen(card, 'pointerleave', () => { if (activeCard === card && activeMode === 'pointer')
            closeChef(); });
        scope.listen(card, 'pointermove', event => {
            if (event.pointerType !== 'mouse' || reduced.matches || !pointer.matches || activeCard !== card || activeMode !== 'pointer' || chef.classList.contains('is-reacting'))
                return;
            if (frame)
                cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                frame = 0;
                const bounds = chef.getBoundingClientRect();
                const dx = event.clientX - (bounds.left + bounds.width / 2);
                const dy = event.clientY - (bounds.top + bounds.height / 2);
                const x = dx < -18 ? 0 : dx > 18 ? 100 : 50;
                const y = dy < -18 ? 0 : dy > 18 ? 100 : 50;
                card.querySelector('.chef-image').style.backgroundPosition = x + '% ' + y + '%';
            });
        }, { passive: true });
        scope.listen(chef, 'click', () => {
            if (activeCard === card && activeMode === 'click')
                closeChef();
            else
                showChef(card, 'click');
        });
        scope.listen(chef, 'focus', () => { if (chef.matches(':focus-visible'))
            showChef(card, 'keyboard'); });
        scope.listen(card, 'focusout', event => { if (!card.contains(event.relatedTarget) && activeCard === card)
            closeChef(); });
    });
    scope.listen(document, 'pointerdown', event => { if (activeMode === 'click' && !event.target.closest('[data-chef]'))
        closeChef(); });
    scope.listen(document, 'keydown', event => { if (event.key === 'Escape')
        closeChef(); });
    scope.listen(reduced, 'change', closeChef);
    const dialog = document.getElementById('plan-dialog');
    const dialogHeading = document.getElementById('dialog-heading');
    const dialogPrice = document.getElementById('dialog-price');
    const dialogDescription = document.getElementById('dialog-description');
    const dialogLabel = document.getElementById('dialog-label');
    const demoLink = document.getElementById('dialog-demo-link');
    const plans = {
        free: { heading: 'Start with Free.', price: '₹0 / month', description: 'No monthly subscription. A 2% fee applies to each order. Guests can choose dishes and quantities from ready-made menus, with a dashboard to track orders.', demo: '/#playground' },
        standard: { heading: 'Choose Standard.', price: '₹1,499 / month', description: 'Direct bookings, a browsable QR menu, dish photos and videos with limited media storage, staff details, roles and shifts. Billed monthly.', demo: '/#workspace-demo' },
        premium: { heading: 'Choose Premium.', price: '₹4,599 for the first month', description: 'The first month includes ₹1,600 setup. From month two: ₹2,999 per month. Review the services included in Premium before choosing.', demo: '/#workspace-demo' },
        tip: { heading: 'Try it at one table first.', price: 'Start small. See it work.', description: 'Create your menu, place its QR code on one table, and try the order flow. Add it to more tables when you’re ready.', demo: '/#playground' }
    };
    const content=document.body;
    ['free','standard','premium'].forEach(key=>{if(content?.dataset[key+'Services'])plans[key].description=content.dataset[key+'Services'];});
    function showPlan(key) {
        const plan = plans[key];
        closeChef();
        dialogHeading.textContent = plan.heading;
        dialogPrice.textContent = plan.price;
        dialogDescription.textContent = plan.description;
        dialogLabel.textContent = key === 'tip' ? 'A QUICK TIP' : 'THE ' + key.toUpperCase() + ' PLAN';
        demoLink.href = plan.demo;
        demoLink.textContent = key === 'free' || key === 'tip' ? 'Try the menu demo' : 'Explore the workspace';
        dialog.showModal();
        scope.onPlanSelected?.(key);
    }
    document.querySelectorAll('[data-choose]').forEach(button => scope.listen(button, 'click', () => showPlan(button.dataset.choose)));
    scope.listen(document.getElementById('open-tip'), 'click', () => showPlan('tip'));
    dialog.querySelectorAll('.dialog-close,.dialog-back').forEach(button => scope.listen(button, 'click', () => dialog.close()));
    scope.listen(dialog, 'click', event => {
        if (event.target !== dialog)
            return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)
            dialog.close();
    });
})();

}
