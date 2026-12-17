"""Bounded-memory gzip extraction and selective JSON decoding; no candidate expansion."""
from pathlib import Path
import base64,gzip,io,json,mmap,re,hashlib,sys
src=Path(sys.argv[1] if len(sys.argv)>1 else r'D:\C2D\Desktop\Code\Lua\inputMethod\shuangpin-layout-benchmark')/'a7_CKT_R11.html'
dest=Path('output/r11-payload.json')
dest.parent.mkdir(parents=True,exist_ok=True)
raw=src.read_bytes(); a=raw.index(b'<script id="payload"'); a=raw.index(b'>',a)+1; b=raw.index(b'</script>',a)
data=io.BytesIO(base64.b64decode(raw[a:b])); del raw
with gzip.GzipFile(fileobj=data) as z, dest.open('wb') as out:
    while chunk:=z.read(1024*1024): out.write(chunk)
token=re.compile(rb'"(?:[^"\\]|\\.)*"|[{}\[\]]')
with dest.open('rb') as f, mmap.mmap(f.fileno(),0,access=mmap.ACCESS_READ) as mm:
    def end_value(pos):
        while mm[pos:pos+1].isspace(): pos+=1
        if mm[pos:pos+1] not in (b'{',b'['):
            decoder=json.JSONDecoder(); _,n=decoder.raw_decode(mm[pos:pos+1024].decode());return pos+n
        depth=0
        for m in token.finditer(mm,pos):
            t=m[0]
            if t in (b'{',b'['): depth+=1
            elif t in (b'}',b']'):
                depth-=1
                if not depth:return m.end()
        raise ValueError(pos)
    def pick(key,start=0,end=None):
        m=re.compile(json.dumps(key).encode()+rb'\s*:').search(mm,start,end or len(mm))
        if not m:raise KeyError(key)
        a=m.end();b=end_value(a)
        return json.loads(mm[a:b]),a,b
    id='T2126-QAZ7-M15-RP34-ER'
    matches=list(re.finditer(json.dumps(id).encode()+rb'\s*:',mm))
    entries=[json.loads(mm[m.end():end_value(m.end())]) for m in matches]
    assert len(entries)==3 and 'publication' in entries[0] and 'v52' in entries[1] and 'q' in entries[2], 'Unexpected atlas structure'
    print('payload bytes',len(mm),'matching records',[(list(e)[:5] if isinstance(e,dict) else type(e).__name__) for e in entries])
    result={'id':id,'sourceSha256':hashlib.sha256(src.read_bytes()).hexdigest(),'entries':entries,'pinyin':pick('pinyin')[0]}
    assert len(result['pinyin'])==len(entries[0]['tonedCodes'])
    for key in ['tonedFilterRowPool','completionBV3','completionBV4','cktV52']:
        if key=='tonedFilterRowPool':
            result[key]=pick(key)[0]
        else:
            found=[]
            for match in re.finditer(json.dumps(key).encode()+rb'\s*:',mm):
                colon=match.end();b=end_value(colon)
                # The root CKT 5.2 block has references; nested summaries do not.
                if key!='cktV52' or re.search(rb'"references"\s*:',mm[colon:b]):
                    found.append((colon,b))
            colon,b=found[-1]
            if key=='cktV52':
                result[key]={'references':pick('references',colon,b)[0],'definition':pick('definition',colon,b)[0]}
            else:
                result[key]={'schemes':{'S005':pick('S005',colon,b)[0]}}
                if key=='completionBV4':result[key]['cognitiveDefaults']=pick('cognitiveDefaults',colon,b)[0]
    Path('output/r11-huandao-selected.json').write_text(json.dumps(result,ensure_ascii=False),encoding='utf-8')
    print('selected bytes',Path('output/r11-huandao-selected.json').stat().st_size)
