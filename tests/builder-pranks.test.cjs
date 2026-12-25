const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function environment() {
    const elements = new Map();
    const timers = new Map();
    let nextTimer = 0;
    const messages = {};
    const document = {
        body: { vanished: false, replaceChildren() { this.vanished = true; } },
        getElementById(id) {
            if (!elements.has(id)) {
                const classes = new Set();
                elements.set(id, { classList: { add: (...names) => names.forEach(n => classes.add(n)), remove: (...names) => names.forEach(n => classes.delete(n)), contains: n => classes.has(n) }, addEventListener() {}, style: {}, appendChild() {}, innerText: '', textContent: '' });
            }
            return elements.get(id);
        },
        createElement() { return { classList: { add() {} }, style: { setProperty() {} }, appendChild() {} }; },
    };
    const context = vm.createContext({ document, window: { addEventListener(type, callback) { messages[type] = callback; } }, Math: Object.create(Math), console,
        setTimeout(fn) { const id = ++nextTimer; timers.set(id, fn); return id; }, clearTimeout(id) { timers.delete(id); },
        setInterval() { return 1; }, clearInterval() {}, requestAnimationFrame(fn) { fn(); } });
    return { context, document, timers, messages };
}

function scriptFrom(html) {
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.ok(scripts.length, 'inline script exists');
    return scripts.at(-1)[1];
}

function buildGame() {
    const env = environment();
    const page = fs.readFileSync('owngames/builder/index.html', 'utf8');
    vm.runInContext(scriptFrom(page), env.context);
    env.context.config = { categories: { Тема: [{ price: '100', question: 'Вопрос?', answer: 'Ответ' }] }, gameTitle: 'Игра', pincode: '', timerSeconds: 60, bgStyle: 'solid', enableKatex: false, enableAnimations: false };
    return vm.runInContext('generateGameHtml(config)', env.context);
}

test('a failed coin toss permanently clears both game windows', () => {
    const admin = environment();
    vm.runInContext(scriptFrom(buildGame()), admin.context);
    const presenter = environment();
    vm.runInContext(scriptFrom(vm.runInContext('buildPresenterHtml()', admin.context)), presenter.context);
    admin.context.Math.random = () => 0.49;
    admin.context.receive = data => presenter.messages.message({ data });
    vm.runInContext("presenterWin = { closed: false, postMessage: receive }; openModal('Вопрос?', 'Ответ', 'btn-0-0')", admin.context);
    assert.equal(admin.document.body.vanished, true);
    assert.equal(presenter.document.body.vanished, true);
    assert.equal(admin.timers.size, 0);
    assert.equal(presenter.timers.size, 0);
    presenter.messages.message({ data: { type: 'OPEN_QUESTION', question: 'Вернись!', timerSeconds: 60 } });
    assert.notEqual(presenter.document.getElementById('modal-question').innerText, 'Вернись!');
});

test('the other half of question openings works normally', () => {
    const admin = environment();
    vm.runInContext(scriptFrom(buildGame()), admin.context);
    const presenter = environment();
    vm.runInContext(scriptFrom(vm.runInContext('buildPresenterHtml()', admin.context)), presenter.context);
    admin.context.Math.random = () => 0.5;
    admin.context.receive = data => presenter.messages.message({ data });
    vm.runInContext("presenterWin = { closed: false, postMessage: receive }; openModal('Вопрос?', 'Ответ', 'btn-0-0')", admin.context);
    for (const env of [admin, presenter]) {
        assert.equal(env.document.body.vanished, false);
        assert.equal(env.document.getElementById('modal-question').innerText, 'Вопрос?');
        assert.equal(env.document.getElementById('timer-banner').classList.contains('active'), true);
    }
    vm.runInContext('closeModal()', admin.context);
    assert.equal(presenter.document.getElementById('modal').classList.contains('active'), false);
});
