/*
 * Entry point of the console server. Starts Express (serves public/ and the
 * GDTF fixture files from ./gdtf), opens the WebSocket endpoint for remotes and
 * hands every connection to the ConsoleServer. Also starts the terminal
 * dashboard.
 */

const ConsoleServer = require('./server/console-server.js');
const Dashboard = require('./server/dashboard.js');
const GdtfShare = require('./server/gdtf-share.js');
const { WebSocketServer } = require('ws');
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');

const dashboard = Dashboard.enabled() ? new Dashboard() : null;
if (dashboard) dashboard.captureConsole();

const app = express();
const GDTF_DIR = path.join(__dirname, 'gdtf');
const gdtfShare = new GdtfShare(GDTF_DIR);
const PORT = Number(process.env.PORT) || 6598;

const consoleServer = new ConsoleServer({ showsDir: process.env.SHOWS_DIR || path.join(__dirname, 'shows') });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/gdtf-share', gdtfShare.router());

/* A fixture type never changes under its hash, so a screen loads it only once. */
app.get('/api/types/:hash', (req, res) => {
    const data = consoleServer.store.types.zipped(req.params.hash);
    if (!data) return res.status(404).send('Not found');
    res.set({ 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=31536000, immutable' });
    res.send(data);
});

app.get('/api/gdtf', (req, res) => {
    fs.readdir(GDTF_DIR, { withFileTypes: true }, (err, entries) => {
        if (err) return res.json({ files: [] });
        const files = entries
            .filter(e => e.isFile() && e.name.toLowerCase().endsWith('.gdtf'))
            .map(e => ({ name: e.name, size: fs.statSync(path.join(GDTF_DIR, e.name)).size }))
            .sort((a, b) => a.name.localeCompare(b.name));
        res.json({ files });
    });
});

app.get('/api/gdtf/:file', (req, res) => {
    const name = path.basename(req.params.file);
    if (!name.toLowerCase().endsWith('.gdtf')) return res.status(400).send('Not a .gdtf file');
    const full = path.join(GDTF_DIR, name);
    if (!fs.existsSync(full)) return res.status(404).send('Not found');
    res.type('application/zip').sendFile(full);
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 * 1024 });
wss.on('connection', (ws, req) => consoleServer.attach(ws, req));

server.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}/`);
    console.log(`Console engine active — remotes connect on ws://localhost:${PORT}/ws`);
    if (dashboard) dashboard.start({ consoleServer, port: PORT });
});