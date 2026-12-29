import type { Pose } from './xray';

/**
 * The X-ray itself: a CT-based body (see docs/BODY.md) is integrated along each ray on the graphics card, then tone
 * mapped with the contrast and device layers, scatter and quantum noise. Everything here is a DESIGN value.
 */

const VOXEL = 1.75;
const ORIGIN = [-230, -135, -896] as const;
const [NX, NY, NZ] = [263, 163, 853];
const COLUMNS = 14;
const ROWS = 11;
const COARSE = 4;

const files = Object.entries(
  import.meta.glob('./body/*.webp', { eager: true, query: '?url', import: 'default' }),
)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, url]) => url);

/** The scan, slice by slice, and a coarse copy for automatic exposure. Loaded once per page. */
interface Body {
  readonly slabs: { first: number; count: number; data: Uint8Array }[];
  readonly coarse: Uint8Array;
}
let loading: Promise<Body> | null = null;

/** A framed page may not read the pixels of a plain image element, so fetch the file first where that works. */
async function picture(url: string): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(await (await fetch(url)).blob());
  } catch {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = url;
    await image.decode();
    return image;
  }
}

async function load(): Promise<Body> {
  const coarse = new Uint8Array(Math.ceil(NX / COARSE) * Math.ceil(NY / COARSE) * Math.ceil(NZ / COARSE));
  const [cx, cy] = [Math.ceil(NX / COARSE), Math.ceil(NY / COARSE)];
  const slabs = await Promise.all(
    files.map(async (url, n) => {
      const image = await picture(url);
      const canvas = document.createElement('canvas');
      canvas.width = NX * COLUMNS;
      const first = n * COLUMNS * ROWS;
      const count = Math.min(COLUMNS * ROWS, NZ - first);
      const data = new Uint8Array(NX * NY * count);
      canvas.height = NY;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      if (!g) throw new Error('no 2D canvas');
      for (let row = 0; row * COLUMNS < count; row += 1) {
        g.drawImage(image, 0, -row * NY);
        const pixels = g.getImageData(0, 0, canvas.width, NY).data;
        for (let col = 0; col < COLUMNS && row * COLUMNS + col < count; col += 1) {
          const k = row * COLUMNS + col;
          for (let y = 0; y < NY; y += 1)
            for (let x = 0; x < NX; x += 1) {
              const v = pixels[(y * canvas.width + col * NX + x) * 4] ?? 0;
              data[(k * NY + y) * NX + x] = v < 4 ? 0 : v;
            }
          if ((first + k) % COARSE === 0)
            for (let y = 0; y < NY; y += COARSE)
              for (let x = 0; x < NX; x += COARSE)
                coarse[(((first + k) / COARSE) * cy + y / COARSE) * cx + x / COARSE] =
                  data[(k * NY + y) * NX + x] ?? 0;
        }
      }
      return { first, count, data };
    }),
  );
  return { slabs, coarse };
}

const VERTEX = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv=p*.5+.5; gl_Position=vec4(p,0.,1.); }`;

/** Rays from the source below the table; matches projector() in xray.ts. */
const RAYS = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 color;
uniform sampler3D body; uniform vec4 pose; uniform vec4 turn; uniform float bones;
const vec3 N=vec3(${NX}.,${NY}.,${NZ}.)*${VOXEL};
const vec3 O=vec3(${ORIGIN.join('.,')}.);
float at(vec3 q){ return texture(body,q).r; }
void main(){
  vec2 s=(uv-.5)*pose.z;
  float c=turn.x,sn=turn.y,cc=turn.z,cs=turn.w;
  vec3 U=vec3(c,sn,0.),V=vec3(sn*cs,-c*cs,cc),D=vec3(-sn*cc,c*cc,cs);
  vec3 a=-750.*D,d=U*s.x+V*s.y+750.*D;
  // From (right-left, front, height) to volume coordinates.
  vec3 o=(vec3(a.x+pose.x,8.-a.y,a.z+pose.y)-O)/N;
  vec3 r=vec3(d.x,-d.y,d.z)/N;
  vec3 i=1./(r+vec3(equal(r,vec3(0.)))*1e-6);
  vec3 t0=(0.-o)*i,t1=(1.-o)*i;
  vec3 lo=min(t0,t1),hi=max(t0,t1);
  float n=max(max(lo.x,lo.y),lo.z),f=min(min(hi.x,hi.y),hi.z);
  color=vec4(0.);
  if(f<=n) return;
  float len=(f-n)*length(d);
  if(bones>.5){
    // The map: lit bone, seen from the front.
    float step=2.2/length(d); vec3 sum=vec3(0.); float left=1.;
    vec3 e=${(VOXEL * 1.2).toFixed(2)}/N;
    for(int k=0;k<330;k++){
      float t=f-float(k)*step; if(t<n||left<.04) break;
      vec3 q=o+r*t; float v=at(q);
      if(v>.445){
        vec3 g=vec3(at(q+vec3(e.x,0,0))-at(q-vec3(e.x,0,0)),at(q+vec3(0,e.y,0))-at(q-vec3(0,e.y,0)),at(q+vec3(0,0,e.z))-at(q-vec3(0,0,e.z)));
        vec3 m=normalize(-g+1e-5);
        float l=.25+.75*max(0.,dot(m,normalize(vec3(-.45,-.8,.5))));
        float A=smoothstep(.445,.6,v)*.42;
        float fade=mix(.55,1.,(t-n)/(f-n));
        sum+=left*A*l*fade*vec3(.86,.83,.76); left*=1.-A;
      }
    }
    color=vec4(sum,1.-left); return;
  }
  int count=int(clamp(len/2.4,8.,230.));
  float dt=(f-n)/float(count),sum=0.;
  float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
  for(int k=0;k<count;k++) sum+=at(o+r*(n+(float(k)+j)*dt));
  // Path length in decimeters of water.
  color=vec4(sum*3.2*len/float(count)*.01,0.,0.,1.);
}`;

const FINISH = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform sampler2D rays,dye,tools,road; uniform vec2 range; uniform float seed,dsa,live,ready; uniform vec2 drift; uniform float size;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float bell(vec2 p,float s){ return hash(p+s*17.3)+hash(p+s*31.7+7.1)+hash(p-s*11.9+3.3)-1.5; }
float grain(vec2 p,float s){ return bell(p,s)*.55+(bell(p+vec2(1,0),s)+bell(p+vec2(0,1),s)+bell(p-vec2(1,0),s)+bell(p-vec2(0,1),s))*.2; }
float path(vec2 q){ return ready>.5?texture(rays,q).r:1.8; }
float wide(vec2 q,float l){ float d=exp2(l)/size; return ready>.5?(textureLod(rays,q,l).r*2.+textureLod(rays,q+vec2(d,0),l).r+textureLod(rays,q-vec2(d,0),l).r+textureLod(rays,q+vec2(0,d),l).r+textureLod(rays,q-vec2(0,d),l).r)/6.:1.8; }
float soft(sampler2D t,vec2 q){ float d=.7/size; return (texture(t,q).r*2.+texture(t,q+vec2(d,0)).r+texture(t,q-vec2(d,0)).r+texture(t,q+vec2(0,d)).r+texture(t,q-vec2(0,d)).r)/6.; }
void main(){
  vec2 q=vec2(uv.x,uv.y);
  float ink=-log(max(.03,soft(dye,q))), metal=-log(max(.03,soft(tools,q)));
  float p=path(q);
  vec2 px=floor(gl_FragCoord.xy/1.5);
  float g=mix(grain(px,seed),grain(px,seed-1.),.35);
  float v;
  if(dsa>.5){
    // Subtraction: anatomy leaves only faint edges where the patient moved.
    float ghost=(path(q+drift/size)-p)*.32;
    v=.775-ink*.62-metal*.07+ghost;
    v+=g*(.018+.012*clamp(p-range.x,0.,2.));
  } else {
    // Dynamic range compression and edge enhancement, as a flat-panel system does.
    float big=wide(q,6.),fine=wide(q,2.2);
    float e=p-(big-(range.x+range.y)*.5)*.5+(p-fine)*.75;
    float x=(e-range.x)/(range.y-range.x);
    v=1.-.9*smoothstep(-.3,1.3,x);
    v=pow(v,1.12)*.86+.03;
    float dim=exp(-ink*.62-metal*1.05);
    v*=mix(1.,dim,.97);
    v+=texture(road,q).r*.34*(1.-.5*v);
    v+=g*(.028+.05*clamp(x,0.,1.))*mix(1.,.7,1.-live);
  }
  vec2 c=abs(uv-.5)*2.; float edge=1.-smoothstep(.72,1.5,length(c));
  v*=mix(.72,1.,edge);
  float box=smoothstep(0.,.006,min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y)));
  color=vec4(vec3(v)*vec3(.985,1.,1.01)*box,1.);
}`;

export interface Frame {
  dye: HTMLCanvasElement;
  tools: HTMLCanvasElement;
  road: HTMLCanvasElement | null;
  dsa: boolean;
  /** Patient drift between the mask and this frame, px. */
  drift: readonly [number, number];
}

/** Null when this browser has no WebGL 2; the caller then draws a plain field. */
export class Gpu {
  readonly canvas = document.createElement('canvas');
  private readonly gl: WebGL2RenderingContext;
  private readonly rays: WebGLProgram;
  private readonly finish: WebGLProgram;
  private readonly body: WebGLTexture;
  private readonly field: WebGLTexture;
  private readonly buffer: WebGLFramebuffer;
  private readonly textures = new Map<string, WebGLTexture>();
  private coarse: Uint8Array | null = null;
  private key = '';
  private seed = 0;
  private range: [number, number] = [0.6, 3];
  private wanted: [number, number] | null = null;
  /** Detector pixels: fewer while the C-arm or table moves. */
  private detail = 0;
  private last = 0;
  private pace = 16;
  ready = false;

  static create(size: number): Gpu | null {
    try {
      return new Gpu(size);
    } catch {
      return null;
    }
  }

  private constructor(private readonly size: number) {
    this.canvas.width = size;
    this.canvas.height = size;
    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('no WebGL 2');
    if (gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) < NZ) throw new Error('3D textures too small');
    this.gl = gl;
    const half =
      gl.getExtension('EXT_color_buffer_float') !== null ||
      gl.getExtension('EXT_color_buffer_half_float') !== null;
    if (!half) throw new Error('no float targets');
    this.rays = this.program(RAYS);
    this.finish = this.program(FINISH);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.body = gl.createTexture();
    this.field = gl.createTexture();
    this.buffer = gl.createFramebuffer();
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindTexture(gl.TEXTURE_3D, this.body);
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R8, NX, NY, NZ);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE],
    ] as const)
      gl.texParameteri(gl.TEXTURE_3D, k, v);
    loading ??= load();
    void loading
      .then((body) => {
        if (gl.isContextLost()) return;
        gl.bindTexture(gl.TEXTURE_3D, this.body);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        for (const s of body.slabs)
          gl.texSubImage3D(
            gl.TEXTURE_3D,
            0,
            0,
            0,
            s.first,
            NX,
            NY,
            s.count,
            gl.RED,
            gl.UNSIGNED_BYTE,
            s.data,
          );
        this.coarse = body.coarse;
        this.key = '';
        this.ready = true;
      })
      .catch(() => {
        loading = null;
      });
  }

  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private program(fragment: string): WebGLProgram {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('no shader');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'p');
    gl.linkProgram(program);
    return program;
  }

  /** Mean path through the field, for automatic brightness: a few dozen rays through the coarse copy. */
  private expose(pose: Pose): void {
    const { coarse } = this;
    if (!coarse) return;
    const rad = Math.PI / 180;
    const [c, s] = [Math.cos(pose.rao * rad), Math.sin(pose.rao * rad)];
    const [cx, cy, cz] = [Math.ceil(NX / COARSE), Math.ceil(NY / COARSE), Math.ceil(NZ / COARSE)];
    const list: number[] = [];
    const grid = 13;
    for (let i = 0; i < grid; i += 1)
      for (let j = 0; j < grid; j += 1) {
        const u = ((i + 0.5) / grid - 0.5) * pose.fov * 0.86;
        const h = ((j + 0.5) / grid - 0.5) * pose.fov * 0.86 + pose.z;
        let sum = 0;
        for (let w = -250; w <= 250; w += 10) {
          const k = (750 + w) / 750;
          const x = Math.round((u * k * c - w * s + pose.x - ORIGIN[0]) / VOXEL / COARSE);
          const y = Math.round((8 - (u * k * s + w * c) - ORIGIN[1]) / VOXEL / COARSE);
          const z = Math.round((h - ORIGIN[2]) / VOXEL / COARSE);
          if (x < 0 || y < 0 || z < 0 || x >= cx || y >= cy || z >= cz) continue;
          sum += coarse[(z * cy + y) * cx + x] ?? 0;
        }
        list.push((sum / 255) * 3.2 * 0.1);
      }
    list.sort((a, b) => a - b);
    const pick = (f: number) => list[Math.floor(f * (list.length - 1))] ?? 1;
    const inside = pick(0.12);
    const dense = pick(0.94);
    const mid = pick(0.5);
    const half = Math.max(0.42, (dense - inside) * 0.5);
    this.wanted = [mid - half * 0.85, mid + half * 0.8];
  }

  private target(texture: WebGLTexture, size: number): void {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, size, size, 0, gl.RED, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private cast(pose: Pose, size: number, bones: boolean, output: WebGLFramebuffer | null): void {
    const { gl, rays } = this;
    const rad = Math.PI / 180;
    gl.useProgram(rays);
    gl.bindFramebuffer(gl.FRAMEBUFFER, output);
    gl.viewport(0, 0, size, size);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, this.body);
    gl.uniform1i(gl.getUniformLocation(rays, 'body'), 0);
    gl.uniform4f(gl.getUniformLocation(rays, 'pose'), pose.x, pose.z, pose.fov, 0);
    gl.uniform4f(
      gl.getUniformLocation(rays, 'turn'),
      Math.cos(pose.rao * rad),
      Math.sin(pose.rao * rad),
      Math.cos(pose.cranial * rad),
      Math.sin(pose.cranial * rad),
    );
    gl.uniform1f(gl.getUniformLocation(rays, 'bones'), bones ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private layer(unit: number, name: string, source: HTMLCanvasElement | null): void {
    const { gl, finish } = this;
    let texture = this.textures.get(name);
    gl.activeTexture(gl.TEXTURE0 + unit);
    if (!texture) {
      texture = gl.createTexture();
      this.textures.set(name, texture);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([0, 0, 0, 255]),
      );
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.uniform1i(gl.getUniformLocation(finish, name), unit);
  }

  /** Lit skeleton for the 3D map, on a transparent field. */
  bones(pose: Pose): HTMLCanvasElement | null {
    if (!this.ready) return null;
    const { gl } = this;
    gl.clearColor(0, 0, 0, 0);
    this.cast(pose, this.size, true, null);
    return this.canvas;
  }

  draw(pose: Pose, frame: Frame): HTMLCanvasElement {
    const { gl, finish } = this;
    const key = `${pose.rao.toFixed(2)}|${pose.cranial.toFixed(2)}|${pose.x.toFixed(2)}|${pose.z.toFixed(2)}|${pose.fov}`;
    if (this.ready) {
      const moving = key !== this.key;
      // Slow graphics get a coarser picture while the table or C-arm moves.
      const now = performance.now();
      if (moving && now - this.last < 400) this.pace += (now - this.last - this.pace) * 0.15;
      this.last = now;
      const want = Math.round(this.size * (this.pace > 60 ? (moving ? 0.25 : 0.5) : moving ? 0.6 : 1));
      if (moving || this.detail < want) {
        this.key = key;
        this.detail = want;
        this.target(this.field, want);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.field, 0);
        this.cast(pose, want, false, this.buffer);
        gl.bindTexture(gl.TEXTURE_2D, this.field);
        gl.generateMipmap(gl.TEXTURE_2D);
        if (moving) this.expose(pose);
      }
      if (this.wanted) {
        const first = this.seed < 3;
        for (const i of [0, 1] as const)
          this.range[i] += (this.wanted[i] - this.range[i]) * (first ? 1 : 0.16);
      }
    }
    this.seed = (this.seed + 1) % 997;
    gl.useProgram(finish);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.size, this.size);
    const set = (name: string, value: number) => gl.uniform1f(gl.getUniformLocation(finish, name), value);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.field);
    gl.uniform1i(gl.getUniformLocation(finish, 'rays'), 0);
    this.layer(1, 'dye', frame.dye);
    this.layer(2, 'tools', frame.tools);
    this.layer(3, 'road', frame.road);
    gl.uniform2f(gl.getUniformLocation(finish, 'range'), this.range[0], this.range[1]);
    gl.uniform2f(gl.getUniformLocation(finish, 'drift'), frame.drift[0], frame.drift[1]);
    set('seed', this.seed);
    set('dsa', frame.dsa ? 1 : 0);
    set('live', 1);
    set('ready', this.ready ? 1 : 0);
    set('size', this.size);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }
}
