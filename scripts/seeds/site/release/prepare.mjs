import {mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {produceArtifact} from '../../../delivery/base/artifact.mjs';
import {generateManagedWorkflow} from '../../../delivery/base/generators/managed.mjs';
import {generateProjectDescriptor} from '../../../delivery/base/generators/project.mjs';
import {loadSetupManifest} from '../../../delivery/base/setup-manifest.mjs';
import {stageInputs} from './build-inputs.mjs';

const root = fileURLToPath(new URL('../../../../',import.meta.url));
const json = value => JSON.stringify(value,null,2) + '\n';
const [mode,...trailing] = process.argv.slice(2);
if (!['--check','--write','--artifact'].includes(mode) || trailing.length) {
  throw Error('Use --check, --write or --artifact after npm run build.');
}
const config = JSON.parse(await readFile(join(root,'packaging.json'),'utf8'));
const project = generateProjectDescriptor(config.project);
const workflow = generateManagedWorkflow(config.managed);
if (config.schema !== 1 || config.managed.artifactFile !== project.deployment.artifactFile ||
    config.managed.buildProfile !== 'project' || config.managed.verificationProfiles.join(',') !== 'full') {
  throw Error('The managed workflow must verify the project and its declared artifact.');
}
const setup = await loadSetupManifest(root,config.setup);
const work = await mkdtemp(join(root,'.resist-delivery-'));
try {
  await stageInputs(root,work);
  const manifest = await produceArtifact({root:work,...config.artifact});
  const {deploymentSpec} = JSON.parse(await readFile(manifest,'utf8'));
  const outputs = {
    'rer-project.json':json({...project,setup:{path:setup.path,sha256:setup.sha256}}),
    'management/integration/deployment-spec.json':json(deploymentSpec),
    '.github/workflows/rer-managed.yml':workflow,
  };
  for (const [name,bytes] of Object.entries(outputs)) {
    const path = join(root,name);
    if (mode === '--write') {
      await mkdir(dirname(path),{recursive:true});
      await writeFile(path,bytes);
    } else if (await readFile(path,'utf8') !== bytes) {
      throw Error(name + ' differs from this build. Review changes before npm run delivery:spec.');
    }
  }
  if (mode === '--artifact') {
    const destination = join(root,'delivery-artifact');
    await mkdir(destination,{mode:0o700});
    try {
      for (const name of ['payload',project.deployment.artifactFile]) {
        await rename(join(work,'delivery-artifact',name),join(destination,name));
      }
    } catch (error) { await rm(destination,{recursive:true,force:true}); throw error; }
    console.log('Wrote unsigned delivery-artifact/' + project.deployment.artifactFile);
  } else {
    console.log(mode === '--check' ? 'Project, setup digest, trusted workflow and deployment declaration match the built Worker.' :
      'Updated the project descriptor, trusted workflow and deployment declaration.');
  }
} finally {
  await rm(work,{recursive:true,force:true});
}
