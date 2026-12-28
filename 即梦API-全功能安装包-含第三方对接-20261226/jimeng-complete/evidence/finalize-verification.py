from pathlib import Path
import json,time,hashlib,datetime,difflib
ROOT=Path(__file__).resolve().parent
exec((ROOT/'verify-delivered.py').read_text(encoding='utf-8').split('try:\n rb(')[0].split("from pathlib import Path\n",1)[1])
try:
 rb(Path(__file__).resolve(),'final_restore_verification_continuation')
 emit({'type':'failure','classification':'own_error','command':'verify-delivered.py first execution','reason':'Python had compiled the old harness before its prompt; the container Image key correction on disk takes effect in this continuation. Retain previous command results.'})
 emit({'type':'failure','classification':'own_error','command':'first six-service test probe','exit_status':127,'reason':'Test harness assumed host python3 exists; it is not installed. The generated six-service start and rollback both ran successfully. The corrected probe runs with Node in the included runtime image instead.'})
 emit({'type':'failure','classification':'defective_test','command':'internal-network published-port probe','reason':'All six restored services remained running. Docker internal-network isolation does not expose the requested host port; use the private bridge IP for this isolated HTTPS test. No application or installation component changed.'})
 before=containers();before_config=hashes()
 proof=json.loads(node('/kit/restore.mjs','verify /restore'));assert proof['result']=='passed'
 plan=json.loads(run('cat '+q(target+'/runtime.json'),True));data=target+'/'+plan['data_relative']
 for name,role in [('final-restore-installer-output.txt','actual_final_installer_stdout'),('final-isolated-website-restore.json','actual_final_website_verification')]:rb(ROOT/name,role)
 smoke=json.loads((ROOT/'final-isolated-website-restore.json').read_text(encoding='utf-8'));assert smoke['result']=='passed'
 permissions=op+'/permission-check';run('mkdir -p '+q(permissions));run('cp -p '+q(data+'/state.json')+' '+q(data+'/master.key')+' '+q(permissions+'/'));run('chown --reference='+q(data)+' '+q(permissions));run('chmod --reference='+q(data)+' '+q(permissions))
 code="const fs=require('fs');const m=fs.readFileSync('/data/master.key');JSON.parse(fs.readFileSync('/data/state.json'));fs.writeFileSync('/data/.backup-permission-check','fixture');fs.unlinkSync('/data/.backup-permission-check');console.log(JSON.stringify({uid:process.getuid(),master_bytes:m.length,read_and_write:true}));"
 permission=json.loads(run('docker run --rm --network none --read-only --cap-drop ALL --user '+q(plan['containers'][0]['Config']['User'])+' -v '+q(permissions+':/data')+' --entrypoint node '+q(runtime)+' -e '+q(code)));assert permission['read_and_write']and permission['master_bytes']==32
 source=plan['containers'][0];cli=next(m for m in source['Mounts']if m['Destination']=='/cli-bin/dreamina-canvas');cli_file=target+'/payload/'+next(m['relative']for m in plan['mounts']if m['source']==cli['Source']);version=run('docker run --rm --network none --read-only -v '+q(cli_file+':/cli-bin/dreamina-canvas:ro')+' --entrypoint /cli-bin/dreamina-canvas '+q(runtime)+' --version').strip()
 # Run all six generated services against a separate data copy. No official network egress.
 fixture=op+'/stack-proof-'+str(int(time.time()));run('mkdir -m 700 '+q(fixture));run('cp -a '+q(target+'/payload')+' '+q(fixture+'/payload'))
 fixture_plan=json.loads(json.dumps(plan));fixture_plan['captured_at']=datetime.datetime.now(datetime.timezone.utc).isoformat()
 for item in fixture_plan['containers']:
  item['HostConfig']['RestartPolicy']={'Name':'no','MaximumRetryCount':0}
  item['HostConfig']['PortBindings']={key:[{'HostIp':'127.0.0.1','HostPort':'0'}]for key,bindings in item['HostConfig'].get('PortBindings',{}).items()if bindings}
 with c.open_sftp()as s:
  with s.open(fixture+'/runtime.json','wb')as f:f.write(json.dumps(fixture_plan).encode())
  s.chmod(fixture+'/runtime.json',0o600)
 run('cp -p '+q(target+'/manifest.json')+' '+q(fixture+'/manifest.json'))
 run('docker run --rm --network none --read-only --user 0:0 --cap-drop ALL --cap-add DAC_OVERRIDE -v '+q(kit+':/kit:ro')+' -v '+q(fixture+':/restore')+' --entrypoint node '+q(runtime)+' /kit/start-generator.mjs /restore '+q(fixture))
 with c.open_sftp()as s:
  with s.open(fixture+'/start.sh','rb')as f:old=f.read().decode()
  new=old.replace('docker network create --label','docker network create --internal --label');assert old!=new
  with s.open(fixture+'/start.sh','wb')as f:f.write(new.encode())
 diff=''.join(difflib.unified_diff(old.splitlines(True),new.splitlines(True),fromfile='generated-start.sh',tofile='isolated-test-start.sh'))
 (ROOT/'isolated-stack-network.patch').write_bytes(diff.encode());rb(ROOT/'isolated-stack-network.patch','test_only_network_isolation_diff')
 upload(ROOT/'stack-probe.mjs',kit+'/stack-probe.mjs')
 run('bash -n '+q(fixture+'/start.sh'));run('bash -n '+q(fixture+'/stop.sh'))
 try:
  run('bash '+q(fixture+'/start.sh'))
  instance=run('cat '+q(fixture+'/snapshot-id.txt')).strip()
  assert json.loads(run('docker network inspect --format '+q('{{json .Internal}}')+' '+q(instance+'-net')))is True
  rows=json.loads(run('docker inspect $(docker ps -aq --filter '+q('label=jimeng.backup.instance='+instance)+')',True))
  proxy=next(row for row in rows if row['Name'].endswith('-jimeng-proxy'));address=proxy['NetworkSettings']['Networks'][instance+'-net']['IPAddress'];assert address
  stack=json.loads(run('docker run --rm --network host --read-only --user 0:0 --cap-drop ALL --cap-add DAC_OVERRIDE -v '+q(kit+':/kit:ro')+' -v '+q(fixture+':/restore:ro')+' --entrypoint node '+q(runtime)+' /kit/stack-probe.mjs /restore 443 '+q(address)));assert stack['result']=='passed'
  rows=json.loads(run('docker inspect $(docker ps -aq --filter '+q('label=jimeng.backup.instance='+instance)+')',True));assert len(rows)==6 and all(row['State']['Running']and row['RestartCount']==0 for row in rows)
  stack.update({'services':6,'all_running':True,'network_internal':True,'external_generation_access':False,'proxy_container':proxy['Name'].lstrip('/')})
  run('docker exec '+q(stack['proxy_container'])+' nginx -t')
 finally:
  run('bash '+q(kit+'/rollback.sh')+' '+q(fixture))
 instance=run('cat '+q(fixture+'/snapshot-id.txt')).strip();assert not run('docker ps -aq --filter '+q('label=jimeng.backup.instance='+instance)).strip()
 after_proof=json.loads(node('/kit/restore.mjs','verify /restore'));assert proof==after_proof
 assert before==containers()and before_config==hashes()
 report={'result':'passed','snapshot_id':summary['snapshot_id'],'snapshot_counts':summary['counts'],'restored_files':proof['files'],'restored_bytes':proof['bytes'],'all_restored_file_sha256_match_original':True,'offline_image_import_executed':True,'source_host_already_had_the_images':True,'fresh_server_with_dns_cutover_tested':False,'website':smoke,'six_service_launcher_verification':stack,'official_cli_version':version,'https_proxy_config_test':'passed','rollback_script_executed':True,'rollback_removed_only_labelled_test_services':True,'restored_copy_sha256_unchanged_after_rollback':True,'source_services_and_configs_unchanged':True,'original_runtime_user_file_permissions':permission,'windows_crlf_metadata_verified':True,'paid_generations':0,'scope':'isolated restore directories; network-none smoke and separate internal-network six-service fixture','undecided_items':[]}
 path=ROOT/'final-restore-verification.json';path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');rb(path,'full_restore_acceptance');print('RESTORE_ACCEPTANCE '+json.dumps(report,ensure_ascii=False),flush=True)
 run('rm -f '+q(op+'/verification-password.txt'))
finally:c.close()
