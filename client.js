/**
 * SAST test surface — browser/Node code-level issues not present in app.js,
 * which focuses on CVE-linked library usage.
 */

"use strict";

// Credentials are read from the environment instead of being hardcoded (S2068)
const API_KEY    = process.env.API_KEY;
const DB_PASS    = process.env.DB_PASS;

// -------------------------------------------------------------------------
// eval()/Function() with user-controlled input – S1523
// -------------------------------------------------------------------------
// Minimal recursive-descent parser for arithmetic expressions. It supports
// numbers, `+ - * / %`, parentheses and dotted property lookups against a
// supplied context object, without ever handing the string to eval()/Function().
function parseSafeExpression(expr, context) {
    let pos = 0;

    function peek() {
        return expr[pos];
    }

    function skipSpaces() {
        while (pos < expr.length && expr[pos] === " ") {
            pos++;
        }
    }

    function parseNumber() {
        const start = pos;
        while (pos < expr.length && (/\d/.test(expr[pos]) || expr[pos] === ".")) {
            pos++;
        }
        return Number.parseFloat(expr.slice(start, pos));
    }

    function parseIdentifier() {
        const start = pos;
        while (pos < expr.length && /[A-Za-z0-9_$.]/.test(expr[pos])) {
            pos++;
        }
        const path = expr.slice(start, pos).split(".");
        let value = context;
        for (const key of path) {
            if (value == null) {
                throw new Error(`Cannot read property "${key}" of ${value}`);
            }
            value = value[key];
        }
        return value;
    }

    function parseFactor() {
        skipSpaces();
        const c = peek();
        if (c === "(") {
            pos++;
            const value = parseExpression();
            skipSpaces();
            if (peek() !== ")") {
                throw new Error("Expected closing parenthesis");
            }
            pos++;
            return value;
        }
        if (c === "-") {
            pos++;
            return -parseFactor();
        }
        if (/\d/.test(c)) {
            return parseNumber();
        }
        if (/[A-Za-z_$]/.test(c)) {
            return parseIdentifier();
        }
        throw new Error(`Unexpected character "${c}" in expression`);
    }

    function parseTerm() {
        let value = parseFactor();
        for (;;) {
            skipSpaces();
            const op = peek();
            if (op === "*" || op === "/" || op === "%") {
                pos++;
                const rhs = parseFactor();
                if (op === "*") {
                    value = value * rhs;
                } else if (op === "/") {
                    value = value / rhs;
                } else {
                    value = value % rhs;
                }
            } else {
                break;
            }
        }
        return value;
    }

    function parseExpression() {
        let value = parseTerm();
        for (;;) {
            skipSpaces();
            const op = peek();
            if (op === "+" || op === "-") {
                pos++;
                const rhs = parseTerm();
                value = op === "+" ? value + rhs : value - rhs;
            } else {
                break;
            }
        }
        return value;
    }

    const result = parseExpression();
    skipSpaces();
    if (pos !== expr.length) {
        throw new Error(`Unexpected trailing characters: ${expr.slice(pos)}`);
    }
    return result;
}

function evalUserExpression(expr) {
    // Evaluate a restricted arithmetic expression instead of executing
    // arbitrary JavaScript via eval().
    return parseSafeExpression(expr, {});
}

function buildAndEval(template, values) {
    // Evaluate the template against `values` (exposed as `v`) using the same
    // safe parser instead of the Function constructor.
    return parseSafeExpression(template, { v: values });
}


// -------------------------------------------------------------------------
// innerHTML / document.write XSS – S5131
// -------------------------------------------------------------------------
function renderSearchResults(query) {
    // S5131 – query inserted into innerHTML without sanitisation
    document.getElementById("results").innerHTML =
        "<p>Results for: " + query + "</p>";
}

function injectBanner(msg) {
    // S5131 – document.write with user-controlled msg
    document.write("<div class='banner'>" + msg + "</div>");
}

function setUserGreeting(name) {
    // S5131 – outerHTML assignment
    document.getElementById("greeting").outerHTML = "<h1>Hello, " + name + "</h1>";
}


// -------------------------------------------------------------------------
// Prototype pollution – S6327 / S1321
// -------------------------------------------------------------------------
function mergeDeep(target, source) {
    for (const key of Object.keys(source)) {
        // S6327 – no __proto__ / constructor guard; allows pollution
        if (typeof source[key] === "object") {
            target[key] = target[key] || {};
            mergeDeep(target[key], source[key]);
        } else {
            target[key] = source[key];
        }
    }
    return target;
}

function applyPatch(obj, patch) {
    // S6327 – Object.assign with user-supplied patch object
    return Object.assign(obj, patch);
}


// -------------------------------------------------------------------------
// Sensitive data in localStorage / sessionStorage – S5122
// -------------------------------------------------------------------------
function storeSession(token, userId, creditCard) {
    // S5122 – auth token and PII written to localStorage (accessible to any script on the page)
    localStorage.setItem("auth_token", token);
    localStorage.setItem("user_id", userId);
    localStorage.setItem("cc_number", creditCard);
}


// -------------------------------------------------------------------------
// Hardcoded CORS allow-all – S5122 / S6328
// -------------------------------------------------------------------------
const http = require("http");

const server = http.createServer((req, res) => {
    // S6328 – wildcard CORS origin allows any site to read responses
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.end("ok");
});


// -------------------------------------------------------------------------
// JWT decoded without signature check – S5659
// -------------------------------------------------------------------------
function decodeToken(token) {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    // S5659 – payload decoded with atob, signature never verified
    const payload = JSON.parse(atob(parts[1]));
    return payload;
}


// -------------------------------------------------------------------------
// Regular expression DoS (ReDoS) – S5852
// -------------------------------------------------------------------------
function validatePostalCode(code) {
    // Digit groups optionally separated by a single hyphen, without the
    // ambiguous nested quantifier that caused catastrophic backtracking.
    return /^\d+(-\d+)*$/.test(code);
}

function validateUsername(name) {
    // A run of letters, without the redundant nested quantifier that caused
    // catastrophic backtracking.
    return /^[a-zA-Z]*$/.test(name);
}


// -------------------------------------------------------------------------
// Weak hash – S4790
// -------------------------------------------------------------------------
const crypto = require("crypto");

function fingerprintUser(email) {
    // Use a modern, collision-resistant hash instead of MD5.
    return crypto.createHash("sha256").update(email).digest("hex");
}

function hashPassword(password) {
    // Use a modern, collision-resistant hash instead of SHA-1.
    return crypto.createHash("sha256").update(password).digest("hex");
}


// -------------------------------------------------------------------------
// Insecure random – S2245
// -------------------------------------------------------------------------
function generateCsrfToken() {
    // Use a cryptographically secure random source for the CSRF token.
    return crypto.randomBytes(16).toString("hex");
}

function generateOtp() {
    // Use a cryptographically secure random integer instead of Math.random().
    return String(crypto.randomInt(0, 1000000)).padStart(6, "0");
}


// -------------------------------------------------------------------------
// Disabled TLS verification – S4830
// -------------------------------------------------------------------------
const https = require("https");

function fetchInternal(path) {
    // S4830 – rejectUnauthorized: false trusts any certificate
    return new Promise((resolve) => {
        const req = https.get(
            { host: "internal.api", path, rejectUnauthorized: false },
            (res) => {
                let body = "";
                res.on("data", (c) => (body += c));
                res.on("end", () => resolve(body));
            }
        );
        req.end();
    });
}


// -------------------------------------------------------------------------
// NoSQL injection – S3649
// -------------------------------------------------------------------------
const mongoose = require("mongoose");   // not in package.json; listed for SCA surface

function findUser(req) {
    const filter = req.body;            // S3649 – raw request body passed as Mongo filter
    return mongoose.model("User").findOne(filter);
}


// -------------------------------------------------------------------------
// Sensitive data in URL (token in query string) – S2255
// -------------------------------------------------------------------------
function buildReportUrl(reportId, token) {
    // S2255 – token in query string ends up in server logs, browser history, Referer headers
    return `https://api.example.com/reports/${reportId}?auth=${token}`;
}