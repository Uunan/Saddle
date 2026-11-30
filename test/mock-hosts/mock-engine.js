(function () {
  function extractNonce(prompt) {
    const m =
      prompt.match(/Live Nonce for THIS reply ONLY:\s*`?([0-9a-f]{6})`?/i) ||
      prompt.match(/Nonce(?:\s+for\s+this\s+reply)?\s*[:=]\s*`?([0-9a-f]{6})`?/i) ||
      prompt.match(/@@([0-9a-f]{6})\b/i);
    return m ? m[1] : 'a1b2c3';
  }

  function getScenario() {
    const params = new URLSearchParams(window.location.search);
    return window.__saddleMockScenario || params.get('scenario') || 'default';
  }

  function buildReply(prompt, turnIndex) {
    const trimmed = prompt.trim();
    if (trimmed.toLowerCase() === 'ping') {
      return {
        prose: 'pong',
        code: 'pong',
      };
    }

    const nonce = extractNonce(prompt);
    const scenario = getScenario();

    if (scenario === 'rate-limit') {
      return { blocker: 'rate_limit' };
    }

    if (scenario === 'dummy-nonce-echo') {
      return {
        prose: 'Selam! Ornek blok:',
        code: [
          '@@000000 say',
          'Ornek',
          '@@000000 write path=bad.txt',
          'should never be written',
          '@@000000 end',
        ].join('\n'),
      };
    }

    if (scenario === 'harness-inspect') {
      if (turnIndex === 1) {
        return {
          prose: 'Searching workspace.',
          code: [
            `@@${nonce} say`,
            'Scanning src and package.json.',
            `@@${nonce} glob pattern=src/**/*.js`,
            `@@${nonce} grep pattern=MAGIC_TOKEN path=src`,
            `@@${nonce} read path=package.json`,
            `@@${nonce} end`,
          ].join('\n'),
        };
      }
      const verified =
        prompt.includes('src/app.js') &&
        prompt.includes('MAGIC_TOKEN') &&
        prompt.includes('"harness-demo"');
      return {
        prose: 'Completed inspection and build.',
        code: [
          `@@${nonce} say`,
          verified ? 'Verified files and wrote lib/final.js.' : 'Missing inspection results.',
          `@@${nonce} mkdir path=lib`,
          `@@${nonce} write path=src/out.js`,
          verified ? 'export const ok = 1;\n' : 'export const ok = 0;\n',
          `@@${nonce} check path=src`,
          `@@${nonce} move from=src/out.js to=lib/final.js`,
          `@@${nonce} done`,
          `@@${nonce} end`,
        ].join('\n'),
      };
    }

    if (scenario === 'preview-runtime-error') {
      if (prompt.includes('PREVIEW_BOOM_99')) {
        return {
          prose: 'Fixing app.js runtime error.',
          code: [
            `@@${nonce} say`,
            'Fixed app.js error.',
            `@@${nonce} write path=app.js`,
            'document.body.setAttribute("data-fixed", "1");\n',
            `@@${nonce} done`,
            `@@${nonce} end`,
          ].join('\n'),
        };
      }
      return {
        prose: 'Created broken preview.',
        code: [
          `@@${nonce} say`,
          'Created app with preview files.',
          `@@${nonce} write path=index.html`,
          '<!doctype html><html><head><title>ErrDemo</title><link rel="stylesheet" href="styles.css"></head><body><h1>ErrDemo</h1><script src="app.js"></script></body></html>',
          `@@${nonce} write path=styles.css`,
          'body { color: #222; }',
          `@@${nonce} write path=app.js`,
          'throw new Error("PREVIEW_BOOM_99");\n',
          `@@${nonce} done`,
          `@@${nonce} end`,
        ].join('\n'),
      };
    }

    if (scenario === 'harness-bridge-run') {
      return {
        prose: 'Running bridge command.',
        code: [
          `@@${nonce} say`,
          'Running node command via terminal bridge.',
          `@@${nonce} run cmd="node -e \\"console.log('BRIDGE_E2E_OK')\\""`,
          `@@${nonce} done`,
          `@@${nonce} end`,
        ].join('\n'),
      };
    }

    if (scenario === 'no-protocol') {
      if (turnIndex === 1) {
        return { prose: 'Here is a plain answer without the saddle block format.' };
      }
      return {
        prose: 'Following the protocol now.',
        code: [
          `@@${nonce} say`,
          'Protocol corrected.',
          `@@${nonce} write path=fixed.txt`,
          'fixed content',
          `@@${nonce} done`,
          `@@${nonce} end`,
        ].join('\n'),
      };
    }

    if (scenario === 'truncated') {
      if (turnIndex === 1) {
        return {
          prose: 'Writing files...',
          code: [
            `@@${nonce} say`,
            'Starting output...',
            `@@${nonce} write path=part1.txt`,
            'hello from part 1',
          ].join('\n'),
        };
      }
      return {
        prose: 'Continuing from last directive.',
        code: [
          `@@${nonce} write path=part2.txt`,
          'hello from part 2',
          `@@${nonce} done`,
          `@@${nonce} end`,
        ].join('\n'),
      };
    }

    if (scenario === 'read-then-write') {
      if (turnIndex === 1) {
        return {
          prose: 'Reading README.md first.',
          code: [
            `@@${nonce} say`,
            'Inspecting README.md.',
            `@@${nonce} read path=README.md`,
            `@@${nonce} end`,
          ].join('\n'),
        };
      }
      const hasSecret = prompt.includes('TOKEN_42');
      return {
        prose: 'Done reading.',
        code: [
          `@@${nonce} say`,
          'Created SUMMARY.md from README.md.',
          `@@${nonce} write path=SUMMARY.md`,
          hasSecret ? 'Verified: TOKEN_42\n' : 'Missing token\n',
          `@@${nonce} done`,
          `@@${nonce} end`,
        ].join('\n'),
      };
    }

    if (scenario === 'edit-fail-then-fix') {
      if (turnIndex === 1) {
        return {
          prose: 'Trying edit.',
          code: [
            `@@${nonce} say`,
            'Updating app.js.',
            `@@${nonce} edit path=app.js`,
            `@@${nonce} find`,
            'DOES_NOT_EXIST',
            `@@${nonce} replace`,
            'updated',
            `@@${nonce} end`,
          ].join('\n'),
        };
      }
      return {
        prose: 'Retrying edit with exact text.',
        code: [
          `@@${nonce} say`,
          'Applied corrected edit to app.js.',
          `@@${nonce} edit path=app.js`,
          `@@${nonce} find`,
          'const count = 1;',
          `@@${nonce} replace`,
          'const count = 2;',
          `@@${nonce} done`,
          `@@${nonce} end`,
        ].join('\n'),
      };
    }

    if (scenario === 'slow-stream') {
      return {
        slow: true,
        prose: 'Working slowly...',
        code: [
          `@@${nonce} say`,
          'Slow response finished.',
          `@@${nonce} write path=slow.txt`,
          'slow content',
          `@@${nonce} done`,
          `@@${nonce} end`,
        ].join('\n'),
      };
    }

    if (scenario === 'long-output') {
      const bigBody = Array.from({ length: 400 }, (_, i) => `line ${i + 1}: saddle test`).join('\n');
      return {
        prose: 'Writing long file.',
        code: [
          `@@${nonce} say`,
          'Generated long.txt.',
          `@@${nonce} write path=long.txt`,
          bigBody,
          `@@${nonce} done`,
          `@@${nonce} end`,
        ].join('\n'),
      };
    }

    // Default / landing page scenario
    return {
      prose: 'Built your landing page.',
      code: [
        `@@${nonce} say`,
        'Landing page files created.',
        `@@${nonce} write path=index.html`,
        '<!doctype html><html><head><title>Saddle Demo</title><link rel="stylesheet" href="styles.css"></head><body><h1>Welcome</h1><script src="app.js"></script></body></html>',
        `@@${nonce} write path=styles.css`,
        'body { font-family: sans-serif; margin: 2rem; }',
        `@@${nonce} write path=app.js`,
        'console.log("loaded");',
        `@@${nonce} done`,
        `@@${nonce} end`,
      ].join('\n'),
    };
  }

  window.SaddleMockHost = {
    init(config) {
      let turnIndex = 0;
      let timer = null;

      window.__hostShortcutCount = 0;
      document.addEventListener('keydown', (e) => {
        if (e.key === '/') {
          window.__hostShortcutCount += 1;
          const el = document.getElementById('host-shortcut-count');
          if (el) el.textContent = String(window.__hostShortcutCount);
        }
      });

      const composer = document.querySelector(config.composerSelector);
      const sendBtn = document.querySelector(config.sendSelector);
      const stopBtn = document.querySelector(config.stopSelector);
      const newChatBtn = document.querySelector(config.newChatSelector);
      const thread = document.querySelector(config.threadSelector);
      const bannerRoot = document.getElementById('mock-banner-root');

      function readComposer() {
        if (!composer) return '';
        return composer.tagName === 'TEXTAREA' ? composer.value : composer.textContent || '';
      }

      function clearComposer() {
        if (!composer) return;
        if (composer.tagName === 'TEXTAREA') composer.value = '';
        else composer.textContent = '';
      }

      function syncSendState() {
        if (!sendBtn) return;
        const hasText = readComposer().trim().length > 0;
        sendBtn.disabled = !hasText;
        sendBtn.setAttribute('aria-disabled', String(!hasText));
      }

      function setGenerating(active) {
        if (stopBtn) {
          stopBtn.style.display = active ? 'inline-flex' : 'none';
          stopBtn.disabled = !active;
        }
        if (sendBtn) {
          sendBtn.style.display = active ? 'none' : 'inline-flex';
        }
      }

      function showBlocker(type) {
        if (!bannerRoot) return;
        bannerRoot.textContent = '';
        const div = document.createElement('div');
        if (type === 'rate_limit') {
          div.setAttribute('data-testid', 'rate-limit-banner');
          div.setAttribute('role', 'alert');
          div.setAttribute('data-type', 'rate-limit');
          div.textContent = 'Rate limit reached. Please wait before sending again.';
        } else if (type === 'login') {
          div.setAttribute('data-testid', 'login-button');
          div.textContent = 'Please log in to continue.';
        }
        bannerRoot.appendChild(div);
      }

      function submitPrompt() {
        const text = readComposer();
        if (!text.trim()) return;
        turnIndex += 1;

        const userMsg = config.createUserMessage(text);
        thread.appendChild(userMsg);
        clearComposer();
        syncSendState();

        const plan = buildReply(text, turnIndex);
        if (plan.blocker) {
          showBlocker(plan.blocker);
          return;
        }

        const { container, proseEl, codeEl } = config.createAssistantMessage();
        thread.appendChild(container);
        setGenerating(true);

        const fullCode = plan.code || '';
        const fullProse = plan.prose || '';
        const stepMs = plan.slow ? 120 : 12;
        const chunkSize = plan.slow ? 8 : Math.max(12, Math.ceil(fullCode.length / 8));
        let cursor = 0;

        proseEl.textContent = fullProse;
        if (!fullCode) {
          setTimeout(() => {
            setGenerating(false);
          }, stepMs);
          return;
        }

        timer = setInterval(() => {
          cursor = Math.min(fullCode.length, cursor + chunkSize);
          codeEl.textContent = fullCode.slice(0, cursor);
          if (cursor >= fullCode.length) {
            clearInterval(timer);
            timer = null;
            setGenerating(false);
          }
        }, stepMs);
      }

      if (composer) {
        composer.addEventListener('input', syncSendState);
        composer.addEventListener('paste', (e) => {
          const text = e.clipboardData?.getData('text/plain');
          if (typeof text === 'string' && composer.tagName !== 'TEXTAREA') {
            e.preventDefault();
            composer.textContent = text;
            syncSendState();
          }
        });
        composer.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submitPrompt();
          }
        });
      }

      if (sendBtn) {
        sendBtn.addEventListener('click', submitPrompt);
      }

      if (stopBtn) {
        stopBtn.addEventListener('click', () => {
          if (timer !== null) {
            clearInterval(timer);
            timer = null;
          }
          setGenerating(false);
        });
      }

      if (newChatBtn) {
        newChatBtn.addEventListener('click', (e) => {
          e.preventDefault();
          turnIndex = 0;
          thread.textContent = '';
          if (bannerRoot) bannerRoot.textContent = '';
        });
      }

      setGenerating(false);
      syncSendState();
    },
  };
})();
