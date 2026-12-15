import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CLI = Path(__file__).resolve().with_name('focus.py')


class Focus(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / 'workspace'
        self.root.mkdir()
        self.file = self.root / 'input.txt'

    def cli(self, *args, code=0):
        result = subprocess.run([sys.executable, '-B', CLI, *args], cwd=self.root,
                                capture_output=True, encoding='utf-8', timeout=10)
        self.assertEqual(result.returncode, code, result.stderr[:200])
        return result.stdout

    def test_pages(self):
        self.file.write_bytes('one\r\n.*λ\nthree\n.*二\n'.encode())
        args = ('search', '--limit', '1', '.*', self.file.name)
        first = self.cli(*args)
        self.assertIn(':2: .*λ', first)
        self.assertIn('omitted=1 skipped=0 | repeat with --offset 1', first)
        self.assertIn(':4: .*二', self.cli(*args, '--offset', '1'))
        self.assertIn(':3: three', self.cli('search', 'ee', self.file.name, '--width', '5'))
        page = self.cli('excerpt', self.file.name, '--start', '2', '--end', '3', '--limit', '1')
        self.assertIn('omitted=1 skipped=0 | repeat with --start 3', page)

    def test_large(self):
        self.file.write_bytes(b'x' * 65535 + 'λhit'.encode() + b'z' * 100000 + b'\n')
        result = self.cli('search', 'λhit', self.file.name, '--width', '10')
        self.assertIn('[-65533]xxλhitzzzz[+99996]', result)
        self.assertLess(len(result), 150)
        self.assertIn('[-65535]λhit[+100000]', self.cli(
            'excerpt', self.file.name, '--column', '65536', '--width', '4'))

    def test_paths(self):
        self.file.write_bytes(b'ok')
        self.assertIn('skipped=3', self.cli('search', 'ok', 'node_modules/a',
                                             'secrets/b', '.env', self.file.name))
        for name in ('../outside', str(self.file)):
            self.cli('excerpt', name, code=2)
        self.file.write_bytes(b'\x00binary')
        self.cli('excerpt', self.file.name, code=2)
        self.cli('run', '--log', self.file.name, '--', sys.executable, '-V', code=2)
        self.assertEqual(self.file.read_bytes(), b'\x00binary')

    def test_escape(self):
        outside = self.root.parent / 'other'
        outside.mkdir()
        (outside / 'data').write_bytes(b'outside')
        link = self.root / 'link'
        if os.name == 'nt':
            import _winapi
            _winapi.CreateJunction(str(outside), str(link))
        else:
            link.symlink_to(outside, target_is_directory=True)
        self.cli('excerpt', 'link/data', code=2)
        self.cli('run', '--log', 'link/new', '--', sys.executable, '-V', code=2)
        self.assertFalse((outside / 'new').exists())

    def test_literal_argv(self):
        script = "import sys; sys.stdout.buffer.write(sys.argv[1].encode())"
        out = self.cli('run', '--', sys.executable, '-B', '-c', script, 'α & echo * | >')
        self.assertEqual(out.splitlines(), ['1: α & echo * | >', 'exit=0 lines=1 omitted=0'])

    def test_incomplete_utf8(self):
        self.file.write_bytes(b'ok\n\xe2\x82')
        self.cli('excerpt', 'input.txt', code=2)

    def test_crlf(self):
        self.file.write_bytes(b'12345\r\n' + b'x' * 65535 + b'\r\n')
        out = self.cli('search', '45', 'input.txt', '--width', '5')
        self.assertIn('1: 12345', out)
        self.assertIn('[+65530]', self.cli('excerpt', 'input.txt', '--width', '5'))

    def test_failure(self):
        payload = b'x' * 65533 + 'ERROR λ\n'.encode() + b'ok\n' * 300 + b'last\n'
        script = ("import sys; sys.stderr.buffer.write(b'x'*65533+'ERROR λ\\n'.encode()); "
                  "sys.stderr.flush(); sys.stdout.buffer.write(b'ok\\n'*300+b'last\\n'); sys.exit(37)")
        out = self.cli('run', '--limit', '3', '--log', 'full.log', '--',
                       sys.executable, '-B', '-c', script, code=37)
        self.assertIn('ERROR λ', out)
        self.assertIn('302: last', out)
        self.assertIn('exit=37 lines=302 omitted=299', out)
        self.assertLess(len(out), 300)
        self.assertEqual((self.root / 'full.log').read_bytes(), payload)


if __name__ == '__main__':
    unittest.main()
