import json,math,zipfile,xml.etree.ElementTree as ET
from pathlib import Path
ns={'m':'http://schemas.microsoft.com/3dmanufacturing/core/2015/02'}
results=[]
for path in sorted(Path('tests/output').glob('*.3mf')):
 root=ET.fromstring(zipfile.ZipFile(path).read('3D/3dmodel.model'))
 assert root.attrib['unit']=='millimeter'
 assert len(root.findall('m:build/m:item',ns))==1
 volume=0;parts=0;points=[]
 for mesh in root.findall('.//m:mesh',ns):
  parts+=1;edges={}
  vs=[tuple(float(v.attrib[k]) for k in 'xyz') for v in mesh.findall('m:vertices/m:vertex',ns)]
  assert all(math.isfinite(n) for v in vs for n in v)
  points.extend(vs);partvol=0
  for t in mesh.findall('m:triangles/m:triangle',ns):
   f=[int(t.attrib[k]) for k in ('v1','v2','v3')]
   a,b,c=[vs[i] for i in f]
   partvol+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6
   for i,j in zip(f,f[1:]+f[:1]):
    key=tuple(sorted((i,j)));count,winding=edges.get(key,(0,0));edges[key]=(count+1,winding+(1 if i<j else -1))
  assert all(e==(2,0) for e in edges.values()),path
  assert partvol>0,path
  volume+=partvol
 bbox=[max(p[i] for p in points)-min(p[i] for p in points) for i in range(3)]
 assert abs(bbox[2]-3)<0.00001
 expected_parts=4 if 'single' in path.name else 7
 assert parts==expected_parts
 result={'file':path.name,'parts':parts,'dimensions_mm':bbox,'volume_mm3':volume,'closed_edges':True,'consistent_winding':True}
 results.append(result);print('PASS exported 3MF',path.name,parts,'parts',bbox)
Path('tests/output/3mf-validation.json').write_text(json.dumps(results,indent=2))
