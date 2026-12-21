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

function buildGame(enabled) {
    const env = environment();
    const page = fs.readFileSync('owngames/builder/index.html', 'utf8');
    vm.runInContext(scriptFrom(page), env.context);
    env.context.config = { categories: { Тема: [{ price: '100', question: 'Вопрос?', answer: 'Ответ' }] }, gameTitle: 'Игра', pincode: '', timerSeconds: 60, bgStyle: 'solid', enableKatex: false, enableAnimations: false, enablePranks: enabled };
    return vm.runInContext('generateGameHtml(config)', env.context);
}

test('generated game synchronizes a temporary prank and preserves timer and question', () => {
    const admin = environment();
    vm.runInContext(scriptFrom(buildGame(true)), admin.context);
    const presenter = environment();
    vm.runInContext(scriptFrom(vm.runInContext('buildPresenterHtml()', admin.context)), presenter.context);
    admin.context.Math.random = () => 0.1;
    admin.context.receive = data => presenter.messages.message({ data });
    vm.runInContext("presenterWin = { closed: false, postMessage: receive }; openModal('Вопрос?', 'Ответ', 'btn-0-0')", admin.context);
    for (const env of [admin, presenter]) {
        assert.equal(env.document.getElementById('prank-screen').classList.contains('active'), true);
        assert.equal(env.document.getElementById('timer-banner').classList.contains('active'), false);
        assert.equal(env.timers.size, 1);
        [...env.timers.values()][0]();
        assert.equal(env.document.getElementById('prank-screen').classList.contains('active'), false);
        assert.equal(env.document.getElementById('timer-banner').classList.contains('active'), true);
        assert.equal(env.document.getElementById('modal-question').innerText, 'Вопрос?');
    }
});

test('50% boundary, disabled setting and closing before reveal', () => {
    for (const [enabled, random, expected] of [[true, 0.49, true], [true, 0.5, false], [false, 0, false]]) {
        const env = environment();
        vm.runInContext(scriptFrom(buildGame(enabled)), env.context);
        env.context.Math.random = () => random;
        vm.runInContext("openModal('Q', 'A', 'btn-0-0')", env.context);
        assert.equal(env.document.getElementById('prank-screen').classList.contains('active'), expected);
        vm.runInContext('closeModal()', env.context);
        assert.equal(env.timers.size, 0);
        assert.equal(env.document.getElementById('prank-screen').classList.contains('active'), false);
    }
});
