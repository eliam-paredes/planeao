// Uso: npm run release            -> 1.1.0 => 1.1.1
//      npm run release -- minor   -> 1.1.0 => 1.2.0
//      npm run release -- major   -> 1.1.0 => 2.0.0
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const run = (cmd) => {
    console.log(`\n> ${cmd}`);
    execSync(cmd, { stdio: 'inherit' });
};

const bump = process.argv[2] ?? 'patch';
if (!['patch', 'minor', 'major'].includes(bump)) {
    console.error(`Tipo de versión inválido: "${bump}". Usa patch, minor o major.`);
    process.exit(1);
}

try {
    run(`npm version ${bump} --no-git-tag-version`);
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

    run('git add -A');
    run(`git commit -m "v${version}"`);
    run('git push');
    run('npm run deploy'); // "predeploy" ejecuta npm run build antes de publicar

    console.log(`\nv${version} publicada.`);
} catch {
    console.error('\nRelease detenido: falló el último comando mostrado arriba.');
    process.exit(1);
}
