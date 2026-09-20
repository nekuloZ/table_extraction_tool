const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const source = fs.readFileSync(path.join(__dirname, '../scripts/rollback.sh'), 'utf8').replace(/\r\n/g, '\n');
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';

function runHealth(failures) {
  const normalized = source.replaceAll('\\"', '"').replaceAll('\\$', '$');
  const start = normalized.includes('# HEALTH_START') ? normalized.indexOf('# HEALTH_START') : normalized.indexOf('for i in $(seq 1 30)');
  const end = normalized.includes('# HEALTH_END') ? normalized.indexOf('# HEALTH_END', start) : normalized.indexOf("python3 -c", start);
  assert.ok(start >= 0 && end > start);
  return spawnSync(bash, ['-c', `set -euo pipefail
port=27890
release=/fixture/release
calls=0
curl() { calls=$((calls+1)); echo "CURL:$*"; if (( calls <= ${failures} )); then return 22; fi; }
sleep() { :; }
sudo() { echo SWITCH; }
${normalized.slice(start,end)}
echo MARKERS_REACHED
`], { encoding: 'utf8', timeout: 10000 });
}
test('rollback exhausted health checks fail before release markers', () => {
  const r = runHealth(30); assert.ifError(r.error);
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.stdout, /SWITCH|MARKERS_REACHED/);
});
test('rollback health recovery has bounded requests and stops when healthy', () => {
  const r = runHealth(2); assert.ifError(r.error);
  assert.equal(r.status, 0, r.stderr);
  assert.equal((r.stdout.match(/CURL:/g)||[]).length, 3);
  for (const line of r.stdout.split('\n').filter(l=>l.startsWith('CURL:'))) {
    assert.match(line, /--connect-timeout 3/); assert.match(line, /--max-time 5/);
  }
});

function pythonBlock(name) {
  const marker = `<<'${name}'\n`;
  const start = source.indexOf(marker);
  const end = source.indexOf(`\n${name}\n`, start);
  assert.ok(start >= 0 && end > start, `actual ${name} block required`);
  return source.slice(start + marker.length, end);
}
const target = { version: '1.1.293', commit: '797e07a', full_commit: '797e07a6690b51873972e6efdf8847d3fd1599e8', release_dir: '/opt/table-extraction-releases/797e07a' };
const current = { version: '1.1.294', commit: 'd189b83', full_commit: 'd189b838b1d11eefa431e7ca6227d305d540202f', release_dir: '/opt/table-extraction-releases/d189b83' };
function fixture(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rollback-manifest-'));
  try {
    const manifest = path.join(dir, 'manifest.json'); const selected = path.join(dir, 'selected.json');
    const original = { current, history: [target, { ...target, commit: 'e7846a8', full_commit: 'e7846a856bc4b567505d675de735b48a501543a6', release_dir: '/opt/table-extraction-releases/e7846a8' }] };
    fs.writeFileSync(manifest, JSON.stringify(original));
    const run = (block, args) => spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', pythonBlock(block), ...args], { encoding: 'utf8', timeout: 10000 });
    fn({ dir, manifest, selected, original, run });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
test('rollback rejects ambiguous version, accepts exact commit without changing manifest', () => fixture(({manifest,selected,original,run}) => {
  const ambiguous = run('PY_SELECT', [manifest, '1.1.293', selected]); assert.notEqual(ambiguous.status, 0);
  const exact = run('PY_SELECT', [manifest, target.full_commit, selected]); assert.equal(exact.status, 0, exact.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(selected)).target, target);
  assert.deepEqual(JSON.parse(fs.readFileSync(manifest)), original);
}));
test('rollback rejects missing target and path outside release root', () => fixture(({manifest,selected,run}) => {
  assert.notEqual(run('PY_SELECT',[manifest,'abcdef0',selected]).status,0);
  fs.writeFileSync(manifest, JSON.stringify({current,history:[{...target,release_dir:'/tmp/other'}]}));
  assert.notEqual(run('PY_SELECT',[manifest,target.full_commit,selected]).status,0);
}));
test('rollback promotes the selected record before filtering history and retains same-version sibling', () => fixture(({dir,manifest,selected,run}) => {
  assert.equal(run('PY_SELECT',[manifest,target.full_commit,selected]).status,0);
  const prepared = path.join(dir,'manifest.next');
  const r = run('PY_PROMOTE',[manifest,selected,prepared]); assert.equal(r.status,0,r.stderr);
  const after=JSON.parse(fs.readFileSync(prepared));
  assert.equal(after.current.full_commit,target.full_commit);
  assert.equal(after.history[0].full_commit,current.full_commit);
  assert.ok(after.history.some(x=>x.commit==='e7846a8'));
  assert.equal(after.history.some(x=>x.full_commit===target.full_commit),false);
  assert.equal(JSON.parse(fs.readFileSync(manifest)).current.full_commit,current.full_commit,'prepare cannot publish marker');
}));
test('rollback refuses concurrent manifest changes before writing a marker', () => fixture(({dir,manifest,selected,run}) => {
  assert.equal(run('PY_SELECT',[manifest,target.full_commit,selected]).status,0);
  fs.appendFileSync(manifest,' ');
  const prepared=path.join(dir,'manifest.next');
  assert.notEqual(run('PY_PROMOTE',[manifest,selected,prepared]).status,0);
  assert.equal(fs.existsSync(prepared),false);
}));
test('rollback validates actual built image before starting health checks', () => {
  const start=source.indexOf('# IMAGE_START'), end=source.indexOf('# IMAGE_END');
  assert.ok(start>=0&&end>start);
  const gate=source.slice(start,end);
  for (const mode of ['ok','build_failed','image_mismatch']) {
    const r=spawnSync(bash,['-c',`set -euo pipefail
project=fixture
release=/fixture/release
sudo() {
  if [[ "$*" == *'build app' ]]; then echo BUILD; [[ '${mode}' != build_failed ]];
  elif [[ "$*" == *'image inspect'* ]]; then echo sha256:expected;
  elif [[ "$*" == *'ps -q app' ]]; then echo fixture-container;
  elif [[ "$*" == *'inspect --format'* ]]; then if [[ '${mode}' == image_mismatch ]]; then echo sha256:wrong; else echo sha256:expected; fi;
  elif [[ "$*" == *'up -d'* ]]; then echo START;
  else return 99; fi
}
${gate}
echo HEALTH_REACHED
`],{encoding:'utf8',timeout:10000});
    assert.ifError(r.error);
    if(mode==='ok') { assert.equal(r.status,0,r.stderr); assert.match(r.stdout,/HEALTH_REACHED/); }
    else {assert.notEqual(r.status,0);assert.doesNotMatch(r.stdout,/HEALTH_REACHED/);}
    if(mode==='build_failed') assert.doesNotMatch(r.stdout,/START/);
  }
});

test('complete remote rollback executes actual Python/filesystem with only platform commands controlled', async t => {
  const marker="<<'REMOTE'\n";
  const start=source.indexOf(marker),end=source.lastIndexOf('\nREMOTE');
  assert.ok(start>=0&&end>start);
  for(const mode of ['ok','health_failed','build_failed','image_mismatch','publish_failed','ambiguous']) {
    await t.test(mode,()=> {
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rollback-flow-')).replaceAll('\\','/');
      try {
        const releases=`${dir}/releases`, manifest=`${releases}/manifest.json`;
        fs.mkdirSync(releases);
        const initial={current:{...current,release_dir:`${releases}/${current.commit}`},history:[{...target,release_dir:`${releases}/${target.commit}`} ]};
        if(mode==='ambiguous') initial.history.push({...target,commit:'e7846a8',full_commit:'e7846a856bc4b567505d675de735b48a501543a6',release_dir:`${releases}/e7846a8`});
        for(const item of [initial.current,...initial.history]) {
          fs.mkdirSync(item.release_dir);
          for(const file of ['compose.yaml','Dockerfile','.env']) fs.writeFileSync(`${item.release_dir}/${file}`,'test fixture only');
        }
        fs.writeFileSync(manifest,JSON.stringify(initial));
        const program=source.slice(start+marker.length,end)
          .replaceAll('/opt/table-extraction-releases',releases)
          .replaceAll('/opt/table-extraction-current',`${dir}/current`);
        const helpers=`
python3() { ${process.platform==='win32'?'python':'command python3'} "$@"; }
mktemp() { if [[ "$*" == *rollback-manifest* ]]; then echo '${dir}/next'; else echo '${dir}/selected'; fi; }
readlink() { if [[ "$1" == -f ]]; then echo "$2"; else echo '${initial.current.release_dir}'; fi; }
sleep() { :; }
curl() { [[ '${mode}' != health_failed ]]; }
sudo() {
  if [[ "$1" == docker ]]; then
    if [[ "$*" == *'build app' ]]; then echo BUILD; [[ '${mode}' != build_failed ]];
    elif [[ "$*" == *'image inspect'* ]]; then echo sha256:expected;
    elif [[ "$*" == *'ps -q app' ]]; then echo fixture-container;
    elif [[ "$*" == *'inspect --format'* ]]; then if [[ '${mode}' == image_mismatch ]]; then echo sha256:wrong; else echo sha256:expected; fi;
    elif [[ "$*" == *'up -d'* ]]; then echo START;
    else return 99; fi
  elif [[ "$1" == ln ]]; then echo "LINK:$*";
  elif [[ "$1" == chmod || "$1" == chown ]]; then :;
  elif [[ "$1" == mv ]]; then echo PUBLISH; if [[ '${mode}' == publish_failed ]]; then return 1; else command "$@"; fi
  else "$@"; fi
}
`;
        const r=spawnSync(bash,['-c',helpers+program,'fixture',mode==='ambiguous'?'1.1.293':target.full_commit,'fixture','27890'],{encoding:'utf8',timeout:15000});
        assert.ifError(r.error);
        const after=JSON.parse(fs.readFileSync(manifest));
        if(mode==='ok') {
          assert.equal(r.status,0,r.stderr);
          assert.equal(after.current.full_commit,target.full_commit);
          assert.equal(after.history[0].full_commit,current.full_commit);
          assert.match(r.stdout,/回滚成功/);
          assert.equal((r.stdout.match(/LINK:/g)||[]).length,1);
        } else {
          assert.notEqual(r.status,0,r.stdout);
          assert.deepEqual(after,initial);
          assert.doesNotMatch(r.stdout,/回滚成功/);
          if(mode==='publish_failed') {
            assert.equal((r.stdout.match(/LINK:/g)||[]).length,2);
            assert.ok(r.stdout.includes(initial.current.release_dir));
          } else assert.doesNotMatch(r.stdout,/LINK:|PUBLISH/);
          if(['ambiguous','build_failed'].includes(mode)) assert.doesNotMatch(r.stdout,/START/);
        }
      } finally { fs.rmSync(dir,{recursive:true,force:true}); }
    });
  }
});
