const state = {
    user: null,
    documents: [],
    activeDocument: null,
    toastTimer: null
};

const elements = {
    signedOut: document.querySelector('#signed-out'),
    workspace: document.querySelector('#workspace'),
    documentList: document.querySelector('#document-list'),
    documentGrid: document.querySelector('#document-grid'),
    librarySection: document.querySelector('#library-section'),
    libraryCount: document.querySelector('#library-count'),
    librarySubtitle: document.querySelector('#library-subtitle'),
    homeView: document.querySelector('#home-view'),
    chatView: document.querySelector('#chat-view'),
    chatTitle: document.querySelector('#chat-title'),
    chatMessages: document.querySelector('#chat-messages'),
    chatForm: document.querySelector('#chat-form'),
    chatInput: document.querySelector('#chat-input'),
    sendMessage: document.querySelector('#send-message'),
    fileInput: document.querySelector('#file-input'),
    dropZone: document.querySelector('#drop-zone'),
    toast: document.querySelector('#toast'),
    avatar: document.querySelector('#user-avatar'),
    avatarFallback: document.querySelector('#avatar-fallback'),
    userName: document.querySelector('#user-name'),
    sidebar: document.querySelector('#sidebar'),
    breadcrumb: document.querySelector('#breadcrumb')
};

const fileTones = ['tone-pink', 'tone-green', 'tone-yellow', 'tone-lilac'];
let toneIndex = 0;

function showToast(message) {
    clearTimeout(state.toastTimer);
    elements.toast.textContent = message;
    elements.toast.classList.add('is-visible');
    state.toastTimer = setTimeout(() => elements.toast.classList.remove('is-visible'), 3500);
}

async function api(url, options = {}) {
    let response;
    try {
        response = await fetch(url, {
            credentials: 'same-origin',
            ...options,
            headers: {
                ...(options.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
                ...options.headers
            }
        });
    } catch (error) {
        if (error instanceof TypeError) {
            throw new Error(
                'Cannot reach the SimpleRAG server. Start it with `npm run start:web`, then open http://localhost:3000.',
                { cause: error }
            );
        }
        throw error;
    }
    if (response.status === 401) {
        state.user = null;
        setSignedOut();
        throw new Error('Your session has ended. Please sign in again.');
    }
    if (response.status === 204) return null;
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Something went wrong.');
    return result;
}

function setSignedOut() {
    elements.workspace.hidden = true;
    elements.signedOut.hidden = false;
    const search = new URLSearchParams(location.search);
    if (search.has('signin')) {
        showToast(
            search.get('signin') === 'cancelled' ? 'Sign-in was cancelled.' : 'Sign-in didn’t finish. Please try again.'
        );
        history.replaceState(null, '', '/');
    }
}

function setSignedIn(user) {
    state.user = user;
    elements.signedOut.hidden = true;
    elements.workspace.hidden = false;
    elements.userName.textContent = user.name || user.email || 'Your account';
    if (user.photoURL) {
        elements.avatar.src = user.photoURL;
        elements.avatar.hidden = false;
        elements.avatarFallback.hidden = true;
    } else {
        elements.avatar.hidden = true;
        elements.avatarFallback.hidden = false;
    }
}

function formatSize(bytes) {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value) {
    if (!value) return 'Just added';
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(value));
}

function getFileTone() {
    const tone = fileTones[toneIndex % fileTones.length];
    toneIndex += 1;
    return tone;
}

function makeDocumentIcon(fileRecord, className) {
    const icon = document.createElement('span');
    icon.className = className;
    icon.textContent = fileRecord.type.toUpperCase();
    icon.setAttribute('aria-hidden', 'true');
    const tone = getFileTone();
    if (tone !== 'tone-pink') icon.classList.add(tone);
    return icon;
}

function createDocumentCard(fileRecord) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'document-card';
    card.addEventListener('click', () => openDocument(fileRecord));

    card.append(makeDocumentIcon(fileRecord, 'file-art'));
    const name = document.createElement('span');
    name.className = 'document-card-name';
    name.textContent = fileRecord.name;
    const meta = document.createElement('span');
    meta.className = 'document-card-meta';
    meta.textContent = `${formatSize(fileRecord.size)}  ·  ${formatDate(fileRecord.createdAt)}`;
    const star = document.createElement('span');
    star.className = 'card-star';
    star.textContent = '✦';
    star.setAttribute('aria-hidden', 'true');
    card.append(name, meta, star);
    return card;
}

function createDocumentLink(fileRecord) {
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'document-link';
    link.classList.toggle('is-active', state.activeDocument?.id === fileRecord.id);
    link.addEventListener('click', () => openDocument(fileRecord));
    const name = document.createElement('span');
    name.className = 'document-link-name';
    name.textContent = fileRecord.name;
    link.append(makeDocumentIcon(fileRecord, 'document-mini-icon'));
    link.append(name);
    return link;
}

function renderDocuments() {
    elements.libraryCount.textContent = String(state.documents.length);
    elements.documentList.replaceChildren();
    elements.documentGrid.replaceChildren();
    elements.librarySection.hidden = state.documents.length === 0;
    elements.librarySubtitle.textContent = state.documents.length
        ? `${state.documents.length} ${state.documents.length === 1 ? 'good read' : 'good reads'}`
        : '';
    if (!state.documents.length) {
        const empty = document.createElement('p');
        empty.className = 'empty-library';
        empty.textContent = 'Your next good read will feel right at home here.';
        elements.documentList.append(empty);
        return;
    }
    for (const item of state.documents) {
        elements.documentList.append(createDocumentLink(item));
        elements.documentGrid.append(createDocumentCard(item));
    }
}

async function loadDocuments() {
    const result = await api('/api/documents');
    state.documents = result.documents;
    renderDocuments();
}

function createMessage(message) {
    const row = document.createElement('div');
    row.className = `message-row${message.role === 'user' ? ' is-user' : ''}`;
    const badge = document.createElement('span');
    badge.className = 'message-badge';
    badge.textContent = message.role === 'user' ? '●' : '✳';
    badge.setAttribute('aria-hidden', 'true');
    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';
    bubble.textContent = message.content;
    if (message.role === 'user') row.append(bubble, badge);
    else row.append(badge, bubble);
    return row;
}

function renderMessages(messages) {
    elements.chatMessages.replaceChildren();
    if (!messages.length) {
        const welcome = document.createElement('div');
        welcome.className = 'chat-welcome';
        const mark = document.createElement('span');
        mark.className = 'chat-welcome-mark';
        mark.textContent = '✳';
        const title = document.createElement('h2');
        title.textContent = 'A fresh page, together.';
        const description = document.createElement('p');
        description.textContent =
            'Ask for a summary, dig into a detail, or follow a surprising idea. Answers are based on this document.';
        welcome.append(mark, title, description);
        elements.chatMessages.append(welcome);
        return;
    }
    for (const message of messages) elements.chatMessages.append(createMessage(message));
    elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
}

async function openDocument(document) {
    state.activeDocument = document;
    elements.homeView.hidden = true;
    elements.chatView.hidden = false;
    elements.chatTitle.textContent = document.name;
    elements.breadcrumb.lastElementChild.textContent = document.name;
    elements.sidebar.classList.remove('is-open');
    renderDocuments();
    renderMessages([]);
    elements.chatInput.focus();
    try {
        const result = await api(`/api/documents/${encodeURIComponent(document.id)}/messages`);
        renderMessages(result.messages);
    } catch (error) {
        showToast(error.message);
    }
}

function showHome() {
    state.activeDocument = null;
    elements.chatView.hidden = true;
    elements.homeView.hidden = false;
    elements.breadcrumb.lastElementChild.textContent = 'Home';
    renderDocuments();
}

async function uploadDocument(file) {
    if (!file) return;
    const form = new FormData();
    form.append('document', file);
    showToast('Adding your document and making it ready to explore…');
    try {
        const result = await api('/api/documents', { method: 'POST', body: form });
        state.documents.unshift(result.document);
        renderDocuments();
        showToast('Your document is ready. What would you like to know?');
        await openDocument(result.document);
    } catch (error) {
        showToast(error.message);
    } finally {
        elements.fileInput.value = '';
    }
}

elements.dropZone.addEventListener('click', (event) => {
    if (event.target.closest('button')) return;
    elements.fileInput.click();
});
elements.dropZone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        elements.fileInput.click();
    }
});
document.querySelector('#choose-file').addEventListener('click', (event) => {
    event.stopPropagation();
    elements.fileInput.click();
});
elements.fileInput.addEventListener('change', () => uploadDocument(elements.fileInput.files[0]));
for (const eventName of ['dragenter', 'dragover']) {
    elements.dropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        elements.dropZone.classList.add('is-dragging');
    });
}
for (const eventName of ['dragleave', 'drop']) {
    elements.dropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        elements.dropZone.classList.remove('is-dragging');
    });
}
elements.dropZone.addEventListener('drop', (event) => uploadDocument(event.dataTransfer.files[0]));

elements.chatForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!state.activeDocument || elements.sendMessage.disabled) return;
    const message = elements.chatInput.value.trim();
    if (!message) return;

    elements.chatInput.value = '';
    elements.sendMessage.disabled = true;
    const existing = Array.from(elements.chatMessages.querySelectorAll('.message-row')).map((row) => row);
    elements.chatMessages.replaceChildren(...existing, createMessage({ role: 'user', content: message }));
    const pending = createMessage({ role: 'assistant', content: 'Let me look through your document…' });
    pending.classList.add('is-pending');
    elements.chatMessages.append(pending);
    elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;

    try {
        const result = await api(`/api/documents/${encodeURIComponent(state.activeDocument.id)}/messages`, {
            method: 'POST',
            body: JSON.stringify({ message })
        });
        pending.replaceWith(createMessage(result.assistantMessage));
        elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
    } catch (error) {
        pending.remove();
        elements.chatMessages.append(createMessage({ role: 'assistant', content: error.message }));
    } finally {
        elements.sendMessage.disabled = false;
        elements.chatInput.focus();
    }
});

document.querySelector('#new-chat').addEventListener('click', () => {
    showHome();
    elements.fileInput.click();
});
document.querySelector('#back-home').addEventListener('click', showHome);
document.querySelector('#menu-toggle').addEventListener('click', () => elements.sidebar.classList.toggle('is-open'));
document.querySelector('#sign-out').addEventListener('click', async () => {
    try {
        await api('/auth/logout', { method: 'POST' });
        setSignedOut();
    } catch (error) {
        showToast(error.message);
    }
});
document.querySelector('#delete-document').addEventListener('click', async () => {
    if (!state.activeDocument || !window.confirm(`Delete “${state.activeDocument.name}” and its chat history?`)) return;
    try {
        await api(`/api/documents/${encodeURIComponent(state.activeDocument.id)}`, { method: 'DELETE' });
        state.documents = state.documents.filter((item) => item.id !== state.activeDocument.id);
        showHome();
        showToast('Document and conversation deleted.');
    } catch (error) {
        showToast(error.message);
    }
});

async function initialize() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/service-worker.js').catch(() => {
            showToast('Offline app features could not be enabled on this browser.');
        });
    }

    try {
        const user = await api('/api/me');
        setSignedIn(user);
        await loadDocuments();
    } catch (error) {
        if (state.user || error.message.startsWith('Cannot reach the SimpleRAG server.')) {
            showToast(error.message);
        }
    }
}

initialize();
