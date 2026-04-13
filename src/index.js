'use strict';

require('dotenv').config();
const { start } = require('./scheduler');

console.log('[social-to-mail] Starting …');
start();
