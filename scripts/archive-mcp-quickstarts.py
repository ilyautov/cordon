"""Publish durable upstream journals and an index from a release run."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import tempfile
from zipfile import ZipFile

SCENARIOS = ('support', 'operations', 'marketplace')
BRANCH = 'mcp-release-evidence'
REF = 'refs/heads/' + BRANCH


def tag_version(tag):
    match = re.fullmatch(
        r'v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'
        r'(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?',
        tag,
    )
    if not match:
        raise ValueError('Expected a semantic version tag: ' + tag)
    prerelease = match[4]
    identifiers = prerelease.split('.') if prerelease else []
    if any(x.isdecimal() and len(x) > 1 and x.startswith('0') for x in identifiers):
        raise ValueError('Numeric prerelease identifiers cannot have leading zeroes: ' + tag)
    order = tuple((0, int(x)) if x.isdecimal() else (1, x) for x in identifiers)
    return (*map(int, match.group(1, 2, 3)), prerelease is None, order)


def collect(repository, tag, commit, run_id):
    endpoint = f'repos/{repository}/actions/runs/{run_id}/artifacts?per_page=100'
    pages = json.loads(subprocess.check_output(['gh', 'api', '--paginate', '--slurp', endpoint]))
    artifacts = [item for page in pages for item in page['artifacts'] if not item['expired']]
    manifest = {'tag': tag, 'commit': commit, 'runId': run_id, 'artifacts': {}}
    journals = {}
    for name in SCENARIOS:
        pattern = re.compile(re.escape(f'{name}-quickstart-{tag}-') + r'([1-9][0-9]*)')
        candidates = [(int(match[1]), item) for item in artifacts if (match := pattern.fullmatch(item['name']))]
        if not candidates:
            raise ValueError('Missing quickstart artifact for ' + name)
        _, artifact = max(candidates, key=lambda candidate: candidate[0])
        archive = subprocess.check_output(['gh', 'api', f"repos/{repository}/actions/artifacts/{artifact['id']}/zip"])
        if artifact['digest'] != 'sha256:' + hashlib.sha256(archive).hexdigest():
            raise ValueError('Artifact digest mismatch for ' + name)
        with ZipFile(io.BytesIO(archive)) as evidence:
            package = json.loads(evidence.read('npm-package.json'))
            journal = evidence.read('upstream.jsonl')
            log = evidence.read('verification.log')
        if package['version'] != tag[1:] or package['gitHead'] != commit:
            raise ValueError('Published package does not match the tag for ' + name)
        if b'Verified exactly three server journal entries from the published quickstart.' not in log:
            raise ValueError('Quickstart did not finish successfully for ' + name)
        if [json.loads(line)['id'] for line in journal.splitlines()] != [3, 4, 8]:
            raise ValueError('Unexpected upstream journal for ' + name)
        manifest['artifacts'][name] = str(artifact['id'])
        journals[name] = journal
    return manifest, journals


def update(directory, manifest, journals):
    tag = manifest['tag']
    archive = directory / tag
    index = archive / 'index.json'
    if index.exists():
        archived = json.loads(index.read_text())
        if archived['commit'] != manifest['commit'] or any(
            (archive / f'{name}.jsonl').read_bytes() != data for name, data in journals.items()
        ):
            raise ValueError('Different evidence already exists for ' + tag)
        # A successful rerun can replace the expiring artifact references.
        if int(manifest['runId']) >= int(archived['runId']) and archived != manifest:
            index.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    else:
        archive.mkdir()
        index.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
        for name, data in journals.items():
            (archive / f'{name}.jsonl').write_bytes(data)
    latest = directory / 'latest.json'
    current = json.loads(latest.read_text()) if latest.exists() else None
    candidate = json.loads(index.read_text())
    if current is None or tag == current['tag'] or (
        (tag_version(tag), int(candidate['runId'])) > (tag_version(current['tag']), int(current['runId']))
    ):
        latest.write_bytes(index.read_bytes())


def publish(remote, manifest, journals):
    for _ in range(5):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)

            def git(*args):
                return subprocess.run(['git', *args], cwd=directory, check=True, stdout=subprocess.PIPE,
                                      text=True).stdout.strip()

            git('init', '--quiet', '--initial-branch=' + BRANCH)
            git('remote', 'add', 'origin', remote)
            head = git('ls-remote', '--heads', 'origin', REF)
            if head:
                git('fetch', '--quiet', '--depth=1', 'origin', REF)
                git('switch', '--quiet', '--detach', 'FETCH_HEAD')
            update(directory, manifest, journals)
            git('add', '--', manifest['tag'], 'latest.json')
            if not git('status', '--porcelain'):
                print('Evidence already published for ' + manifest['tag'])
                return
            git('-c', 'user.name=github-actions[bot]', '-c',
                'user.email=41898282+github-actions[bot]@users.noreply.github.com',
                'commit', '--quiet', '-m', 'Archive MCP quickstarts for ' + manifest['tag'])
            try:
                git('push', 'origin', 'HEAD:' + REF)
                return
            except subprocess.CalledProcessError:
                if head == git('ls-remote', '--heads', 'origin', REF):
                    raise
                print('Evidence branch advanced. Retrying against its new head.')
    raise RuntimeError('Could not publish evidence after five attempts')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('repository')
    parser.add_argument('tag')
    parser.add_argument('commit')
    parser.add_argument('run_id')
    parser.add_argument('remote')
    args = parser.parse_args()
    tag_version(args.tag)
    if not re.fullmatch(r'[a-f0-9]{40}', args.commit) or not args.run_id.isdecimal():
        parser.error('Expected a commit SHA and numeric run ID')
    manifest, journals = collect(args.repository, args.tag, args.commit, args.run_id)
    publish(args.remote, manifest, journals)


if __name__ == '__main__':
    main()
