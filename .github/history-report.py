"""Validate a Gitleaks JSON report without printing secret material."""
import json
import re
import sys
from collections import Counter
from pathlib import Path


def inspect(report, status):
    if type(status) is not int or status not in (0, 10):
        raise ValueError('invalid scanner status')
    if not isinstance(report, list):
        raise ValueError('report must be a JSON array')
    if bool(report) != (status == 10):
        raise ValueError('scanner exit and findings disagree')
    items = []
    for row in report:
        if not isinstance(row, dict):
            raise ValueError('invalid finding')
        rule, file, line, commit = (row.get(k) for k in ('RuleID', 'File', 'StartLine', 'Commit'))
        if (not isinstance(rule, str) or not re.fullmatch(r'[A-Za-z0-9_.-]{1,128}', rule)
                or not isinstance(file, str) or not file or len(file) > 4096
                or type(line) is not int or line < 1
                or not isinstance(commit, str) or not re.fullmatch(r'[a-f0-9]{40}|[a-f0-9]{64}', commit)):
            raise ValueError('invalid finding metadata')
        items.append(dict(RuleID=rule, File=file, StartLine=line, Commit=commit))
    return items


def run(path, status, emit=print):
    try:
        with Path(path).open(encoding='utf-8') as source:
            items = inspect(json.load(source), status)
    except (OSError, ValueError, RecursionError):
        # Do not relay exception text, report contents or raw scanner output.
        emit('::error::Missing, invalid or inconsistent Gitleaks report')
        return 1
    emit('Historical findings: ' + str(len(items)))
    for rule, count in sorted(Counter(x['RuleID'] for x in items).items()):
        emit(json.dumps({'rule': rule, 'count': count}))
    for row in items[:100]:
        emit(json.dumps(row))
    if len(items) > 100:
        emit('Additional findings omitted from logs')
    return int(bool(items))


def self_test():
    import tempfile
    from unittest import TestCase
    t = TestCase()
    row = dict(RuleID='synthetic', File='fixture.txt', StartLine=1, Commit='a'*40,
               Secret='SYNTHETIC_PRIVATE_MARKER', Match='SYNTHETIC_PRIVATE_MARKER')
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / 'report.json'
        for content, status, expected in [
            (None, 0, 1), (None, 10, 1), ('null', 0, 1), ('{}', 0, 1),
            ('[', 0, 1), ('[]', 0, 0), ('[]', 10, 1),
            (json.dumps([row]), 0, 1), (json.dumps([row]), 10, 1),
            ('[]', 2, 1), (json.dumps([None]), 10, 1),
            (json.dumps([dict(row, StartLine=True)]), 10, 1),
            (json.dumps([dict(row, Commit='bad')]), 10, 1),
            (json.dumps([row]*101), 10, 1),
        ]:
            if path.exists():
                path.unlink()
            if content is not None:
                path.write_text(content, encoding='utf-8')
            out = []
            t.assertEqual(run(path, status, out.append), expected)
            t.assertNotIn('SYNTHETIC_PRIVATE_MARKER', '\n'.join(out))
            if content == json.dumps([row]) and status == 10:
                t.assertIn('Historical findings: 1', out)
            if content == json.dumps([row]*101):
                t.assertIn('Additional findings omitted from logs', out)
                t.assertEqual(sum('"RuleID"' in x for x in out), 100)
    print('PASS history report validation: 14 cases')


if __name__ == '__main__':
    if sys.argv[1:] == ['--self-test']:
        self_test()
    elif len(sys.argv) == 3 and sys.argv[2] in ('0', '10'):
        sys.exit(run(sys.argv[1], int(sys.argv[2])))
    else:
        sys.exit('Invalid arguments')
