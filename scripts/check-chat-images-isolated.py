"""Real Chromium -> Vite -> PMO -> PostgreSQL/RustFS with a Multica test double.

Run from a trusted Docker host: python3 scripts/check-chat-images-isolated.py ../pmo_backend
Requires boto3, installed frontend + backend dev dependencies and Playwright Chromium.
Starts and removes its own loopback-only containers. No deployment configuration used.
"""
import os
from pathlib import Path
import secrets
import signal
import socket
import subprocess as sp
import sys
import tempfile
import time

import boto3
from botocore.config import Config

scripts = Path(__file__).resolve().parent
frontend = scripts.parent
backend = Path(sys.argv[1]).resolve(strict=True)
local_env = {k: os.environ[k] for k in ('PATH', 'HOME', 'USER', 'LANG', 'LC_ALL') if k in os.environ}
containers = []
peer = None


def container(*args):
    cid = sp.check_output(['docker', 'run', '--rm', '-d', *args], text=True).strip()
    containers.append(cid)
    return cid


def mapped_port(cid, port):
    address = sp.check_output(['docker', 'port', cid, f'{port}/tcp'], text=True).strip()
    assert address.startswith('127.0.0.1:')
    return address.split(':')[1]


def wait_until(check, seconds=60):
    deadline = time.monotonic() + seconds
    while not check():
        if time.monotonic() > deadline:
            raise TimeoutError('Sandbox did not become ready')
        time.sleep(.3)


try:
    secret = secrets.token_hex(16)
    token = secrets.token_hex(16)
    pg = container('-p', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD=' + secret, 'pgvector/pgvector:pg17')
    fs = container('-p', '127.0.0.1::9000', '-e', 'RUSTFS_ACCESS_KEY=fixture151',
                   '-e', 'RUSTFS_SECRET_KEY=' + secret, 'rustfs/rustfs:latest', '/data')
    endpoint = 'http://127.0.0.1:' + mapped_port(fs, 9000)
    wait_until(lambda: sp.call(['docker', 'exec', pg, 'pg_isready', '-U', 'postgres'],
                               stdout=sp.DEVNULL, stderr=sp.DEVNULL) == 0)
    bucket = 'pair151'
    s3 = boto3.client('s3', endpoint_url=endpoint, aws_access_key_id='fixture151', aws_secret_access_key=secret,
                      region_name='us-east-1', config=Config(retries={'total_max_attempts': 1}))

    def s3_ready():
        from botocore.exceptions import BotoCoreError, ClientError
        try:
            s3.list_buckets()
            return True
        except (BotoCoreError, ClientError):
            return False

    wait_until(s3_ready)
    s3.create_bucket(Bucket=bucket)
    s3.put_bucket_cors(Bucket=bucket, CORSConfiguration={'CORSRules': [
        {'AllowedOrigins': ['*'], 'AllowedMethods': ['PUT'], 'AllowedHeaders': ['Content-Type']}]})
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    env = {**local_env, 'SHELL': '/bin/sh', 'DB_HOST': '127.0.0.1', 'DB_USER': 'postgres', 'DB_PASSWORD': secret,
           'PAIR_DB_PORT': mapped_port(pg, 5432), 'MIX_ENV': 'dev', 'ERL_FLAGS': '+S 4:4', 'PORT': str(port),
           'RINTO_TOKEN': token, 'RINTO_S3_ENDPOINT': endpoint, 'RINTO_S3_BUCKET': bucket,
           'RINTO_S3_REGION': 'us-east-1', 'RINTO_S3_ACCESS_KEY_ID': 'fixture151', 'RINTO_S3_SECRET_ACCESS_KEY': secret}
    chrome = os.getenv('CHROME_PATH') or sp.check_output(
        ['node', '-e', "console.log(require('playwright-core').chromium.executablePath())"], cwd=frontend, text=True).strip()
    # Do not retain dev logs (they can contain pre-signed URLs).
    with tempfile.TemporaryDirectory() as tmp:
        log = Path(tmp) / 'backend.log'
        with log.open('w') as out:
            peer = sp.Popen(['mix', 'run', '--no-start', str(scripts / 'fixtures/chat-image-peer.exs')], cwd=backend,
                            env=env, stdout=out, stderr=sp.STDOUT, stdin=sp.PIPE, start_new_session=True)
        wait_until(lambda: peer.poll() is not None or 'PAIR151_READY' in log.read_text(), 180)
        assert peer.poll() is None, 'Isolated migration/boot failed; verify backend dev dependencies'
        for mode, tail in [('ready', '5'), ('pending', '6')]:
            runner = {**local_env, 'CHROME_PATH': chrome, 'API_TOKEN': token, 'API_PROXY_TARGET': f'http://127.0.0.1:{port}',
                      'PMO_CHAT_TEST_SESSION': '018cccc4-7abf-7000-8000-00000000007' + tail,
                      'PMO_CHAT_TEST_TITLE': 'Pair151 ' + mode, 'PMO_CHAT_EXPECT_PENDING': str(int(mode == 'pending')),
                      'PMO_CHAT_CHECK_DISCARD': '1', 'PMO_CHAT_TEST_LEGACY_TITLE': 'Pair151 legacy'}
            sp.run(['node', 'scripts/check-chat-images-paired.mjs'], cwd=frontend, env=runner, timeout=165, check=True)
        peer.communicate(input=b'verify\n', timeout=60)
        assert peer.returncode == 0 and 'PAIR151_CLEAN' in log.read_text()
        keys = [entry['Key'] for entry in s3.list_objects_v2(Bucket=bucket)['Contents']]
        assert len(keys) == 3 and all(key.startswith('attachments/') for key in keys), 'Only three bound images should remain'
        print('PASS private bucket: both abandoned applications/staging objects reclaimed; historical and sent images retained.')
finally:
    if peer and peer.poll() is None:
        os.killpg(peer.pid, signal.SIGTERM)
        try:
            peer.wait(8)
        except sp.TimeoutExpired:
            os.killpg(peer.pid, signal.SIGKILL)
            peer.wait()
    for cid in reversed(containers):
        sp.run(['docker', 'rm', '-f', cid], check=True, stdout=sp.DEVNULL)
