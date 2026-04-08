'use strict';
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.makeSearchCmd = exports.deactivate = exports.activate = exports.rgflagmap = exports.rgoptions = void 0;

const vscode = require("vscode");
const path = require("path");
const fs = require("fs");
const net = require("net");
const os = require("os");
const cp = require("child_process");

let findCmd;
let fzfCmd;
let initialCwd;
let rgFlags;
let fzfPipe;
let fzfPipeScript;
let fzfQuote = "'";

// Safe cd command for Zsh/Bash
const gitTopLevelDirectoryCmd = "cd \"$(git rev-parse --show-toplevel 2>/dev/null || pwd)\"";

var rgoptions;
(function (rgoptions) {
    rgoptions["CaseSensitive"] = "Case sensitive";
    rgoptions["IgnoreCase"] = "Ignore case";
    rgoptions["SmartCase"] = "Smart case";
})(rgoptions = exports.rgoptions || (exports.rgoptions = {}));

exports.rgflagmap = new Map([
    [rgoptions.CaseSensitive, "--case-sensitive"],
    [rgoptions.IgnoreCase, "--ignore-case"],
    [rgoptions.SmartCase, "--smart-case"]
]);

function applyConfig() {
    var _a, _b, _c;
    let cfg = vscode.workspace.getConfiguration('fzf-quick-open');
    fzfCmd = (_a = cfg.get('fuzzyCmd')) !== null && _a !== void 0 ? _a : "fzf";
    findCmd = cfg.get('findDirectoriesCmd');
    initialCwd = cfg.get('initialWorkingDirectory');
    let rgopt = cfg.get('ripgrepSearchStyle');
    rgFlags = ((_b = exports.rgflagmap.get(rgopt)) !== null && _b !== void 0 ? _b : "--case-sensitive") + ' ';
    rgFlags += (_c = cfg.get('ripgrepOptions')) !== null && _c !== void 0 ? _c : "";
    rgFlags = rgFlags.trim();
    fzfQuote = "'";
}

function isWindows() {
    return process.platform === 'win32';
}

function getPath(arg, pwd) {
    if (!path.isAbsolute(arg)) {
        arg = path.join(pwd, arg);
    }
    if (fs.existsSync(arg)) {
        return arg;
    } else {
        return undefined;
    }
}

// Dynamically finds the WezTerm GUI PID and generates the UNIX Socket environment variable 
// due to this issue https://github.com/wezterm/wezterm/issues/4456#issuecomment-2661203304
function getWeztermEnv() {
    let env = Object.assign({}, process.env);
    if (isWindows()) {
        try {
            // Find the PID of wezterm-gui.exe using PowerShell safely
            let psCmd = `(Get-Process wezterm-gui -ErrorAction SilentlyContinue | Select-Object -First 1).Id`;
            let pid = cp.execSync(`powershell.exe -NoProfile -NonInteractive -Command "${psCmd}"`, { encoding: 'utf8' }).trim();
            
            if (pid) {
                // Construct path: $HOME/.local/share/wezterm/gui-sock-<pid>
                let sockPath = path.join(os.homedir(), '.local', 'share', 'wezterm', `gui-sock-${pid}`);
                // Ensure forward slashes for the variable
                env['WEZTERM_UNIX_SOCKET'] = sockPath.replace(/\\/g, '/');
            }
        } catch (e) {
        }
    }
    return env;
}

// Spawns tab utilizing the injected Socket env var, types the command without Enter, copies to clipboard!
function launchWezterm(cwdStr, cmdStr) {
    if (!cwdStr) cwdStr = initialCwd || process.cwd();
    
    // Converts C:\Users\user to c:/Users/user for Bash/Zsh
    let safeCwd = cwdStr.replace(/\\/g, '/');

    // Final cleanly formatted string. e.g. cd "c:/Users/user/project" && ...
    let finalCmd = `cd "${safeCwd}" && ${cmdStr}`;

    // ALWAYS copy to clipboard as a reliable fallback
    vscode.env.clipboard.writeText(finalCmd);

    // Fetch env with dynamically found socket
    let execEnv = getWeztermEnv();
    try {
            // cp.execSync(`wezterm cli activate-pane --pane-id 0`, {
            //         env: execEnv,
            //         stdio: 'ignore'
            //         });
            setTimeout(() => {
                cp.spawnSync('wezterm', ['cli', 'send-text', '--no-paste'], {
                    input: finalCmd + "\n",
                    encoding: 'utf8',
                    env: execEnv
                });
                vscode.window.showInformationMessage("Command sent directly to WezTerm Tab! (Also copied to clipboard)");
                // Focus on WezTerm with glazewm
                cp.execSync('glazewm command focus --direction down');
                // try {
                    // cp.execSync('glazewm command focus --direction down', { env: process.env, shell: true });
                // } catch (e) {
                    // vscode.window.showErrorMessage('Failed to focus window:');
                // }
            }, 1000);
    } catch (e) {
        let errMsg = e.stderr ? e.stderr.toString().trim() : e.message;
        vscode.window.showErrorMessage(`Failed to connect to WezTerm IPC.\nError: ${errMsg}\n\Command has been copied to your clipboard. Paste it into WezTerm manually!`);
    }
}

function getPwdCwd() {
    if (vscode.window.activeTextEditor) {
        return path.dirname(vscode.window.activeTextEditor.document.fileName);
    }
    return initialCwd || process.cwd();
}

function getFzfCmd() {
    return fzfCmd;
}

function getScriptCmd() {
    let scriptPath = getFzfPipeScript().replace(/\\/g, '/');
    return `"${scriptPath}"`;
}

// Exactly outputs: '\\?\pipe\fzf-pipe-PID' (with single quotes around it) for Zsh/Bash
function getFzfPipeArg() {
    return `'\\\\?\\pipe\\fzf-pipe-${process.pid}'`;
}

function getCodeOpenFileCmd() {
    return `${getFzfCmd()} | ${getScriptCmd()} open ${getFzfPipeArg()}`;
}

function getCodeOpenFolderCmd() {
    return `${getFzfCmd()} | ${getScriptCmd()} add ${getFzfPipeArg()}`;
}

function getFindCmd() {
    return findCmd;
}

function getFzfPipe() {
    return fzfPipe || "";
}

function getFzfPipeScript() {
    return fzfPipeScript || "";
}

function getQuote() {
    return fzfQuote;
}

function processCommandInput(data) {
    let [cmd, pwd, arg] = data.toString().trim().split('$$');
    cmd = cmd.trim();
    pwd = pwd.trim();
    arg = arg.trim();
    if (arg === "") return;

    if (cmd === 'open') {
        let filename = getPath(arg, pwd);
        if (!filename) return;
        vscode.window.showTextDocument(vscode.Uri.file(filename));
    } else if (cmd === 'add') {
        let folder = getPath(arg, pwd);
        if (!folder) return;
        vscode.workspace.updateWorkspaceFolders(vscode.workspace.workspaceFolders ? vscode.workspace.workspaceFolders.length : 0, null, { uri: vscode.Uri.file(folder) });
        vscode.commands.executeCommand('workbench.view.explorer');
    } else if (cmd === 'rg') {
        let [file, linestr, colstr] = arg.split(':');
        let filename = getPath(file, pwd);
        if (!filename) return;
        let line = parseInt(linestr) - 1;
        let col = parseInt(colstr) - 1;
        vscode.window.showTextDocument(vscode.Uri.file(filename)).then((ed) => {
            let start = new vscode.Position(line, col);
            ed.selection = new vscode.Selection(start, start);
            ed.revealRange(new vscode.Range(start, start));
        });
    }
}

function listenToFifo(fifo) {
    fs.open(fifo, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK, (err, fd) => {
        const pipe = new net.Socket({ fd: fd, allowHalfOpen: true });
        pipe.on('data', (data) => processCommandInput(data));
        pipe.on('end', () => listenToFifo(fifo));
    });
}

function setupWindowsPipe() {
    let server = net.createServer((socket) => socket.on('data', processCommandInput));
    let idx = 0;
    while (!fzfPipe) {
        try {
            let pipe = `\\\\?\\pipe\\fzf-pipe-${process.pid}`;
            if (idx > 0) pipe += `-${idx}`;
            server.listen(pipe);
            fzfPipe = pipe;
        } catch (e) {
            if (e.code === 'EADDRINUSE') ++idx;
            else throw e;
        }
    }
}

function setupPOSIXPipe() {
    let idx = 0;
    while (!fzfPipe && idx < 10) {
        try {
            let pipe = path.join(os.tmpdir(), `fzf-pipe-${process.pid}`);
            if (idx > 0) pipe += `-${idx}`;
            cp.execSync(`mkfifo -m 600 ${pipe}`);
            fzfPipe = pipe;
        } catch (e) {
            ++idx;
        }
    }
    listenToFifo(fzfPipe);
}

function setupPipesAndListeners() {
    if (isWindows()) setupWindowsPipe();
    else setupPOSIXPipe();
}

function activate(context) {
    var _a, _b;
    applyConfig();
    setupPipesAndListeners();
    fzfPipeScript = (_b = (_a = vscode.extensions.getExtension('rlivings39.fzf-quick-open')) === null || _a === void 0 ? void 0 : _a.extensionPath) !== null && _b !== void 0 ? _b : "";
    fzfPipeScript = path.join(fzfPipeScript, 'scripts', 'topipe.' + (isWindows() ? "bat" : "sh"));
    
    vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('fzf-quick-open') || e.affectsConfiguration('terminal.integrated.shell.windows')) applyConfig();
    });

    context.subscriptions.push(vscode.commands.registerCommand('fzf-quick-open.runFzfFile', () => {
        launchWezterm(initialCwd, getCodeOpenFileCmd());
    }));

    context.subscriptions.push(vscode.commands.registerCommand('fzf-quick-open.runFzfFilePwd', () => {
        launchWezterm(getPwdCwd(), getCodeOpenFileCmd());
    }));

    context.subscriptions.push(vscode.commands.registerCommand('fzf-quick-open.runFzfFileProjectRoot', () => {
        launchWezterm(getPwdCwd(), `${gitTopLevelDirectoryCmd} && ${getCodeOpenFileCmd()}`);
    }));

    context.subscriptions.push(vscode.commands.registerCommand('fzf-quick-open.runFzfAddWorkspaceFolder', () => {
        launchWezterm(initialCwd, `${getFindCmd()} | ${getCodeOpenFolderCmd()}`);
    }));

    context.subscriptions.push(vscode.commands.registerCommand('fzf-quick-open.runFzfAddWorkspaceFolderPwd', () => {
        launchWezterm(getPwdCwd(), `${getFindCmd()} | ${getCodeOpenFolderCmd()}`);
    }));

    context.subscriptions.push(vscode.commands.registerCommand('fzf-quick-open.runFzfSearch', () => __awaiter(this, void 0, void 0, function* () {
        let pattern = yield getSearchText();
        if (pattern === undefined) return;
        launchWezterm(initialCwd, makeSearchCmd(pattern));
    })));

    context.subscriptions.push(vscode.commands.registerCommand('fzf-quick-open.runFzfSearchPwd', () => __awaiter(this, void 0, void 0, function* () {
        let pattern = yield getSearchText();
        if (pattern === undefined) return;
        launchWezterm(getPwdCwd(), makeSearchCmd(pattern));
    })));

    context.subscriptions.push(vscode.commands.registerCommand('fzf-quick-open.runFzfSearchProjectRoot', () => __awaiter(this, void 0, void 0, function* () {
        let pattern = yield getSearchText();
        if (pattern === undefined) return;
        launchWezterm(getPwdCwd(), `${gitTopLevelDirectoryCmd} && ${makeSearchCmd(pattern)}`);
    })));
}
exports.activate = activate;

function getSearchText() {
    var _a, _b, _c;
    return __awaiter(this, void 0, void 0, function* () {
        let activeSelection = (_a = vscode.window.activeTextEditor) === null || _a === void 0 ? void 0 : _a.selection;
        let value = undefined;
        if (activeSelection) {
            let activeRange;
            if (activeSelection.isEmpty) {
                activeRange = (_b = vscode.window.activeTextEditor) === null || _b === void 0 ? void 0 : _b.document.getWordRangeAtPosition(activeSelection.active);
            } else {
                activeRange = activeSelection;
            }
            value = activeRange ? (_c = vscode.window.activeTextEditor) === null || _c === void 0 ? void 0 : _c.document.getText(activeRange) : undefined;
        }
        value = value || ".*";
        let pattern = yield vscode.window.showInputBox({ prompt: "Search pattern", value: value });
        return pattern;
    });
}

function deactivate() {
    if (!isWindows() && fzfPipe) {
        fs.unlinkSync(fzfPipe);
        fzfPipe = undefined;
    }
}
exports.deactivate = deactivate;

function makeSearchCmd(pattern) {
    let q = getQuote();
    let pipeArg = getFzfPipeArg();

    // The perfect single-line Bash function! Uses your literal path styles perfectly.
    return `rgf_fzf() { local TMP_FILE=$(mktemp); rg ${q}${pattern}${q} ${rgFlags} --vimgrep --color ansi > "$TMP_FILE" 2>/dev/null; cat "$TMP_FILE" | ${getFzfCmd()} --ansi | ${getScriptCmd()} rg ${pipeArg}; rm -f "$TMP_FILE"; }; rgf_fzf`;
}
exports.makeSearchCmd = makeSearchCmd;
//# sourceMappingURL=extension.js.map