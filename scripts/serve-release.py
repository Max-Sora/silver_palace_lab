"""Offline preview. Run beside site/ or point --site to an extracted release."""
import argparse,os,sys,hashlib,json,gzip,io
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit,unquote
parser=argparse.ArgumentParser()
parser.add_argument('--site',type=Path,default=Path(__file__).parent/'site')
parser.add_argument('--port',type=int,default=18906)
parser.add_argument('--prefix',default='/')
parser.add_argument('--verify',action='store_true')
parser.add_argument('--check-only',action='store_true')
parser.add_argument('--open',action='store_true',help='Open a browser only after binding the local port')
args=parser.parse_args()
site=args.site.resolve(strict=True)
if not (site/'index.html').is_file():sys.exit('Missing index.html')
if args.verify or args.check_only:
    manifest=json.loads((site.parent/'checksums.json').read_text('utf8'))
    found={f.relative_to(site).as_posix():hashlib.sha256(f.read_bytes()).hexdigest() for f in site.rglob('*') if f.is_file()}
    if found!=manifest:sys.exit('Release checksum mismatch')
    print('Verified',len(found),flush=True)
    if args.check_only:sys.exit()
policy = site.parent/'csp.txt'
csp = policy.read_text(encoding='utf8').strip() if policy.exists() else None
if csp and any(s in csp for s in ('\r','\n')):sys.exit('Invalid CSP')
class Handler(SimpleHTTPRequestHandler):
    def list_directory(self,path):return self.send_error(404)
    def log_message(self,*args):pass
    def translate_path(self,url):
        path=unquote(urlsplit(url).path)
        if not path.startswith(args.prefix):return str(site/'_missing_')
        rel=path[len(args.prefix):] or 'index.html'
        if '\\' in rel or ':' in rel or '..' in rel.split('/') or '\x00' in rel:return str(site/'_missing_')
        loc=(site/rel).resolve()
        return str(loc if loc.is_relative_to(site) else site/'_missing_')
    def guess_type(self,path):
        return {'.json':'application/json','.js':'text/javascript','.bin':'application/octet-stream'}.get(Path(path).suffix,super().guess_type(path))
    def end_headers(self):
        path=urlsplit(self.path).path
        immutable = any(path.startswith(args.prefix+part+'/') for part in ('presets/roster','presets/team','presets/clock','presets/recommend','presets/original'))
        self.send_header('Cache-Control','public, max-age=31536000, immutable, no-transform' if immutable else 'no-store' if path in (args.prefix, args.prefix+'index.html', args.prefix+'presets/index.json', args.prefix+'presets/home.json', args.prefix+'presets/quick/keys.json') else 'no-cache')
        if csp:self.send_header('Content-Security-Policy',csp)
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        super().end_headers()
    def send_head(self):
        if self.headers.get('Host') not in (f'127.0.0.1:{args.port}',f'localhost:{args.port}'):return self.send_error(403)
        path=Path(self.translate_path(self.path))
        if path.suffix=='.json' and path.is_file() and path.stat().st_size>10000 and 'gzip' in self.headers.get('Accept-Encoding',''):
            data=gzip.compress(path.read_bytes(),compresslevel=2,mtime=0)
            self.send_response(200)
            self.send_header('Content-Type','application/json')
            self.send_header('Content-Encoding','gzip')
            self.send_header('Content-Length',str(len(data)))
            self.send_header('Vary','Accept-Encoding')
            self.end_headers()
            return io.BytesIO(data)
        return super().send_head()
class Server(ThreadingHTTPServer):
    request_queue_size=96
    def handle_error(self,request,address):
        if not isinstance(sys.exc_info()[1],ConnectionError):super().handle_error(request,address)
with Server(('127.0.0.1',args.port),Handler) as server:
    url=f'http://127.0.0.1:{args.port}{args.prefix}'
    print(url,flush=True)
    if args.open:
        import webbrowser
        from threading import Thread
        Thread(target=webbrowser.open,args=(url,),daemon=True).start()
    server.serve_forever()
