(() => {
    // Controls marked data-js-only stay hidden until this class is set (see styles.css).
    document.documentElement.classList.add('js');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const easeOut = getComputedStyle(document.documentElement).getPropertyValue('--ease-out').trim();

    // Segmented switches: a button sets data-state on the nearest [data-state] scope, and CSS shows the
    // scope's matching [data-when] parts.
    const bindSwitch = (group, onChange) => {
        const scope = group.closest('[data-state]');
        const buttons = [...group.querySelectorAll('button')];
        buttons.forEach((button) => {
            button.addEventListener('click', () => {
                if (scope.dataset.state === button.value) {
                    return;
                }
                scope.dataset.state = button.value;
                buttons.forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
                onChange?.(button);
            });
        });
    };

    // RGTA's 16 x 16 search tokens around the target box, as in training (sample_target and
    // _boxes_to_token_masks): a square search region four times the box size, the tokens the box overlaps
    // as foreground, the one-token ring around them as boundary.
    const drawTokens = (svg) => {
        const [x, y, w, h] = svg.dataset.box.split(' ').map(Number);
        const [, , frameW, frameH] = svg.getAttribute('viewBox').split(' ').map(Number);
        const size = Math.ceil(Math.sqrt(w * h) * 4);
        const left = Math.round(x + w / 2 - size / 2);
        const top = Math.round(y + h / 2 - size / 2);
        // The box in token units: centred in the search region.
        const bx = ((size - 1) / 2 - w / 2) / size * 16;
        const by = ((size - 1) / 2 - h / 2) / size * 16;
        const bw = w / size * 16;
        const bh = h / size * 16;
        const fx0 = Math.min(15, Math.max(0, Math.floor(bx)));
        const fy0 = Math.min(15, Math.max(0, Math.floor(by)));
        const fx1 = Math.max(fx0 + 1, Math.min(16, Math.ceil(bx + bw)));
        const fy1 = Math.max(fy0 + 1, Math.min(16, Math.ceil(by + bh)));
        const rect = (x0, y0, x1, y1) => `M${x0} ${y0}H${x1}V${y1}H${x0}Z`;
        const lines = Array.from({length: 17}, (_, i) => `M${i} 0v16M0 ${i}h16`).join('');

        const add = (parent, tag, attributes) => {
            const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
            Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
            return parent.appendChild(node);
        };
        // Darken the frame outside the search region.
        add(svg, 'path', {class: 'token-outside', d: rect(0, 0, frameW, frameH) + rect(left, top, left + size, top + size)});
        const tokens = add(svg, 'g', {transform: `translate(${left} ${top}) scale(${size / 16})`});
        add(tokens, 'path', {
            class: 'token-bd',
            d: rect(Math.max(0, fx0 - 1), Math.max(0, fy0 - 1), Math.min(16, fx1 + 1), Math.min(16, fy1 + 1)) + rect(fx0, fy0, fx1, fy1),
        });
        add(tokens, 'path', {class: 'token-fg', d: rect(fx0, fy0, fx1, fy1)});
        add(tokens, 'path', {class: 'token-grid', d: lines});
        add(tokens, 'rect', {class: 'token-box', x: bx, y: by, width: bw, height: bh});
    };

    // Hero: drag the divider between the RGB frame and the SCAH or RGTA view, and switch between the two views.
    const setupHero = () => {
        const compare = document.querySelector('[data-compare]');
        const range = compare.querySelector('input[type="range"]');
        const group = compare.closest('[data-state]').querySelector('[data-switch]');
        let label = group.querySelector('[aria-pressed="true"]').dataset.label;
        let slide;
        const setSplit = () => {
            const value = range.value;
            compare.style.setProperty('--split', `${value}%`);
            range.setAttribute('aria-valuetext', `RGB ${value}%, ${label} ${100 - value}%`);
        };
        const intro = () => {
            slide?.cancel();
            if (!reduceMotion.matches) {
                slide = compare.animate({'--split': ['100%', '50%']}, {
                    duration: 1500, delay: 250, easing: easeOut, fill: 'backwards',
                });
            }
        };

        drawTokens(compare.querySelector('[data-box]'));
        setSplit();
        range.addEventListener('input', () => {
            slide?.cancel();
            setSplit();
        });
        bindSwitch(group, (button) => {
            label = button.dataset.label;
            range.value = 50;
            setSplit();
            intro();
        });

        const images = [...compare.querySelectorAll('img')];
        Promise.allSettled(images.map((image) => image.decode())).then(() => {
            if (!slide && range.value === '50') intro();
        });
    };

    // Each table body contains a tracker heading and its three training settings.
    const setupChart = () => {
        const chart = document.querySelector('[data-chart]');
        const list = chart.querySelector('.chart-rows');
        const template = chart.querySelector('template');
        const groups = document.querySelector('.results-table').tBodies;
        const plots = Array.from(groups, (group, index) => {
            const [heading, base, wildlife, ours] = group.rows;
            const row = template.content.firstElementChild.cloneNode(true);
            row.style.setProperty('--i', index);
            row.querySelector('.chart-name').textContent = heading.querySelector('strong').textContent;
            list.append(row);
            return {row, base, wildlife, ours};
        });
        const setMetric = () => {
            const column = chart.dataset.state === 'auc' ? 1 : 2;
            for (const {row, base, wildlife, ours} of plots) {
                row.style.setProperty('--base', base.cells[column].textContent);
                row.style.setProperty('--wl', wildlife.cells[column].textContent);
                row.style.setProperty('--ours', ours.cells[column].textContent);
                row.querySelector('.chart-value').textContent = ours.cells[column].textContent;
            }
        };
        setMetric();
        bindSwitch(chart.querySelector('[data-switch]'), setMetric);
        if (reduceMotion.matches) {
            return;
        }
        chart.classList.add('is-pending');
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                chart.classList.remove('is-pending');
                observer.disconnect();
            }
        }, {threshold: 0.35});
        observer.observe(chart);
    };

    // Gallery: open frames in a dialog, with previous/next and arrow keys.
    const setupViewer = () => {
        const viewer = document.querySelector('[data-viewer]');
        const frames = [...document.querySelectorAll('.sheet a')];
        const img = viewer.querySelector('[data-viewer-img]');
        const title = viewer.querySelector('[data-viewer-title]');
        const count = viewer.querySelector('[data-viewer-count]');
        let index = 0;

        // step: -1 for Previous, 1 for Next, 0 when the viewer opens.
        const show = (next, step = 0) => {
            index = (next + frames.length) % frames.length;
            const frame = frames[index];
            if (step && !reduceMotion.matches) {
                img.animate([
                    {opacity: 0, transform: `translateX(${step * 32}px)`},
                    {opacity: 1, transform: 'translateX(0)'},
                ], {duration: 280, easing: easeOut});
            }
            // Show the cached thumbnail at once, then swap in the full frame when it arrives.
            img.src = frame.querySelector('img').src;
            const full = new Image();
            full.addEventListener('load', () => {
                if (frames[index] === frame) {
                    img.src = full.src;
                }
            }, {once: true});
            full.src = frame.href;
            const name = frame.textContent.trim();
            img.alt = `${name} frame from Wildlife-LT`;
            title.textContent = name;
            count.textContent = `${index + 1} of ${frames.length}`;
        };

        frames.forEach((frame, i) => {
            frame.addEventListener('click', (event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                    return;
                }
                event.preventDefault();
                show(i);
                viewer.showModal();
            });
        });

        viewer.querySelector('[data-viewer-prev]').addEventListener('click', () => show(index - 1, -1));
        viewer.querySelector('[data-viewer-next]').addEventListener('click', () => show(index + 1, 1));
        viewer.querySelector('[data-viewer-close]').addEventListener('click', () => viewer.close());
        viewer.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                const step = event.key === 'ArrowLeft' ? -1 : 1;
                show(index + step, step);
            }
        });
        viewer.addEventListener('click', (event) => {
            if (event.target === viewer) {
                viewer.close();
            }
        });
        viewer.addEventListener('close', () => frames[index].focus());
    };

    // Citation: copy the BibTeX entry. The Clipboard API is missing outside secure contexts (plain http).
    const setupCopy = () => {
        const copy = document.querySelector('[data-copy]');
        if (!navigator.clipboard) {
            copy.remove();
            return;
        }
        const source = document.getElementById(copy.dataset.copy);
        const status = document.querySelector('[data-copy-status]');
        const label = copy.querySelector('[data-copy-label]');
        let timer;
        copy.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(source.textContent);
                copy.classList.add('is-done');
                label.textContent = 'Copied';
                status.textContent = 'BibTeX copied to the clipboard.';
            } catch {
                copy.classList.remove('is-done');
                label.textContent = 'Copy failed';
                status.textContent = 'Copying failed. Select the entry and copy it manually.';
            }
            clearTimeout(timer);
            timer = setTimeout(() => {
                copy.classList.remove('is-done');
                label.textContent = 'Copy';
                status.textContent = '';
            }, 2500);
        });
    };

    // Navigation: mark the section currently in view.
    const setupNav = () => {
        const header = document.querySelector('.site-header');
        const strip = document.querySelector('.nav-links');
        const links = [...strip.querySelectorAll('a')]
            .map((link) => ({link, target: document.querySelector(link.getAttribute('href'))}));
        let current = null;
        let ticking = false;

        const updateCurrent = () => {
            ticking = false;
            const offset = header.offsetHeight + 32;
            // A short final section may never reach the top of the viewport.
            const atEnd = Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight;
            const next = atEnd ? links.at(-1).link
                : links.findLast(({target}) => target.getBoundingClientRect().top <= offset)?.link;
            if (next === current) {
                return;
            }
            current?.removeAttribute('aria-current');
            next?.setAttribute('aria-current', 'true');
            current = next;
            if (next && strip.scrollWidth > strip.clientWidth) {
                strip.scrollTo({
                    left: next.parentElement.offsetLeft - strip.offsetLeft - 24,
                    behavior: reduceMotion.matches ? 'auto' : 'smooth',
                });
            }
        };

        const scheduleUpdate = () => {
            if (!ticking) {
                ticking = true;
                requestAnimationFrame(updateCurrent);
            }
        };
        window.addEventListener('scroll', scheduleUpdate, {passive: true});
        window.addEventListener('resize', scheduleUpdate);
        updateCurrent();
    };

    setupHero();
    setupChart();
    bindSwitch(document.querySelector('.framework [data-switch]'));
    setupViewer();
    setupCopy();
    setupNav();
})();
