const http = require('http');
const fs = require('fs');
const path = require('path');
const root = __dirname;
const server = http.createServer((request, response) => {
  const name = decodeURIComponent((request.url || '/').split('?')[0]);
  const file = path.join(root, name === '/' ? 'feixian-county.html' : name.replace(/^\//, ''));
  fs.readFile(file, (error, body) => {
    if (error) {
      response.writeHead(404);
      response.end('missing');
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(body);
  });
});
server.listen(8765, '127.0.0.1', () => console.log('up'));
