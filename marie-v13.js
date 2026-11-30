'use strict';

const AsteriaMarieV13 = (() => {
  const vertex = `
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform vec3 eye;
uniform mat3 basis;
uniform vec2 scale;
uniform vec4 actor;
varying vec3 worldNormal;
varying vec2 texCoord;
void main() {
  float c = cos(actor.w), s = sin(actor.w);
  vec3 world = actor.xyz + vec3(c*position.x+s*position.z,position.y,-s*position.x+c*position.z);
  worldNormal = vec3(c*normal.x+s*normal.z,normal.y,-s*normal.x+c*normal.z);
  texCoord = uv;
  vec3 offset = world - eye;
  vec3 view = vec3(dot(basis[0],offset),dot(basis[1],offset),dot(basis[2],offset));
  gl_Position = vec4(view.xy/scale,view.z*1.00753-.15056,view.z);
}`;
  const fragment = `
precision mediump float;
uniform sampler2D image;
uniform vec3 windowTint, lightDirection, bridgeLighting;
varying vec3 worldNormal;
varying vec2 texCoord;
void main() {
  vec4 albedo = texture2D(image,texCoord);
  if (albedo.a < .12) discard;
  vec3 n = normalize(worldNormal);
  float key = max(0.0,dot(n,normalize(vec3(-.32,.60,-.72))));
  float fill = max(0.0,dot(n,normalize(vec3(.52,.62,.43))));
  float window = max(0.0,dot(n,lightDirection));
  vec3 light = vec3(.62+.23*key+.11*fill+.15*bridgeLighting.x)
    + windowTint*.14*window
    + vec3(.10,.20,.37)*bridgeLighting.y + vec3(.19,.07,.025)*bridgeLighting.z;
  gl_FragColor = vec4(albedo.rgb*light, albedo.a);
}`;

  async function load() {
    const response = await fetch('assets/crew/marie-v13.bin');
    if (!response.ok || !response.body) throw Error('Marie model HTTP ' + response.status);
    const payload = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    let cursor = 4;
    function take(length) {
      if (cursor + length > payload.byteLength) throw Error('Incomplete Marie model');
      const buffer = payload.slice(cursor, cursor + length);
      cursor += length;
      return buffer;
    }
    function read(Type, count) {
      return new Type(take(count * Type.BYTES_PER_ELEMENT));
    }
    const headerSize = new DataView(payload).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(take(headerSize)));
    const {vertices, materials, bones, sources, influences} = header;
    const mesh = Float32Array.from(read(Int16Array, vertices*8), v => v/8192);
    const source = read(Uint16Array, vertices);
    const indices = read(Uint16Array, header.indices);
    const offsets = read(Uint32Array, sources);
    const joints = read(Uint8Array, influences);
    const weights = Float32Array.from(read(Uint16Array, influences), v => v/65535);
    const blink = read(Int16Array, (sources-1)*3);
    const skirt = new Uint8Array(vertices);
    const textures = materials.map(material => {
      if (material.skirt) {
        for (let i = material.start; i < material.start + material.count; i++) skirt[indices[i]] = 1;
      }
      return new Blob([take(material.bytes)], {type:'image/webp'});
    });
    return {mesh, source, indices, offsets, joints, weights, blink, skirt, materials, textures, bones};
  }

  function decodeImage(blob) {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.src = url;
    return image.decode().then(() => image).finally(() => URL.revokeObjectURL(url));
  }

  function deform(model, {skin, blink}, sit, output) {
    const {mesh, source, offsets, joints, weights, skirt} = model;
    const delta = blink/32767;
    const ease = AsteriaMarieV13Pose.ease;
    const c = Math.cos(-.98), s = Math.sin(-.98);
    for (let i=0, k=0; i<source.length; i++, k+=8) {
      const index = source[i];
      const offset = index*3;
      const x = mesh[k] + model.blink[offset]*delta;
      const y = mesh[k+1] + model.blink[offset+1]*delta;
      const z = mesh[k+2] + model.blink[offset+2]*delta;
      const nx = mesh[k+3], ny = mesh[k+4], nz = mesh[k+5];
      let px=0, py=0, pz=0, ax=0, ay=0, az=0;
      for (let j=offsets[index]; j<offsets[index+1]; j++) {
        const m = skin[joints[j]], w = weights[j];
        px += w*(m[0]*x + m[4]*y + m[8]*z + m[12]);
        py += w*(m[1]*x + m[5]*y + m[9]*z + m[13]);
        pz += w*(m[2]*x + m[6]*y + m[10]*z + m[14]);
        ax += w*(m[0]*nx + m[4]*ny + m[8]*nz);
        ay += w*(m[1]*nx + m[5]*ny + m[9]*nz);
        az += w*(m[2]*nx + m[6]*ny + m[10]*nz);
      }
      // Ver13's seated skirt approximation, applied only to the dress material.
      if (sit && skirt[i]) {
        const fold = sit*ease((.11-y)/.23)*ease((z+.035)/.13);
        const dy = y-.05, dz = z-.028;
        px += fold*(x-px);
        py += fold*(.05+c*dy-s*dz-py);
        pz += fold*(.028+s*dy+c*dz-pz);
        ax += fold*(nx-ax);
        ay += fold*(c*ny-s*nz-ay);
        az += fold*(s*ny+c*nz-az);
      }
      output[k] = px;
      output[k+1] = py;
      output[k+2] = pz;
      output[k+3] = ax;
      output[k+4] = ay;
      output[k+5] = az;
    }
  }

  function bind(gl, link, check) {
    let disposed = false, program, elements, vertices, model, animate, output, previous, motion;
    let uniforms, attributes;
    const textures = [];
    function release() {
      disposed = true;
      textures.forEach(texture => gl.deleteTexture(texture));
      if (program) gl.deleteProgram(program);
      if (elements) gl.deleteBuffer(elements);
      if (vertices) gl.deleteBuffer(vertices);
      delete gl.canvas.dataset.crewModel;
    }
    load().then(async data => {
      if (disposed) return;
      const images = await Promise.all(data.textures.map(decodeImage));
      if (disposed || gl.isContextLost()) return;
      program = link(vertex, fragment);
      uniforms = Object.fromEntries(['eye','basis','scale','actor','image','windowTint','lightDirection','bridgeLighting']
        .map(name => [name,gl.getUniformLocation(program,name)]));
      attributes = ['position','normal','uv'].map(name => gl.getAttribLocation(program,name));
      vertices = gl.createBuffer();
      elements = gl.createBuffer();
      if (!vertices || !elements) throw Error('Marie mesh allocation failed');
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,data.indices,gl.STATIC_DRAW);
      gl.activeTexture(gl.TEXTURE0);
      const maximum = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
      for (const image of images) {
        if (image.width > maximum || image.height > maximum) throw Error('Marie texture exceeds GPU limits');
        const texture = gl.createTexture();
        if (!texture) throw Error('Marie texture allocation failed');
        textures.push(texture);
        gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
      check(gl,'Marie Ver13 model');
      animate = AsteriaMarieV13Pose.create(data.bones);
      output = data.mesh.slice();
      model = data;
    }).catch(error => {
      if (disposed) return;
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
      release();
      console.warn('Using compact crew model:', error.message);
    });
    return {
      get ready() { return !!model && !disposed; },
      draw(matrix,camera,xScale,yScale,pose,light) {
        if (!this.ready) return null;
        const [x,z] = pose.point;
        const u = uniforms;
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
        if (!previous || (pose !== previous && (pose.reduced || pose.state !== previous.state || pose.time-previous.time >= 1/30))) {
          motion = animate(pose);
          deform(model,motion,pose.sit,output);
          gl.bufferData(gl.ARRAY_BUFFER,output,gl.DYNAMIC_DRAW);
          previous = pose;
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements);
        attributes.forEach((location,i) => {
          gl.enableVertexAttribArray(location);
          gl.vertexAttribPointer(location,i===2 ? 2 : 3,gl.FLOAT,false,32,[0,12,24][i]);
        });
        gl.uniform3fv(u.eye,camera);
        gl.uniformMatrix3fv(u.basis,false,matrix);
        gl.uniform2f(u.scale,xScale,yScale);
        gl.uniform4f(u.actor,x,-.96-motion.drop,z-.32*previous.sit,pose.direction+Math.PI);
        gl.uniform3fv(u.windowTint,light.tint);
        gl.uniform3fv(u.lightDirection,light.direction);
        gl.uniform3fv(u.bridgeLighting,light.levels);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform1i(u.image,0);
        model.materials.forEach(({start,count,highlight},i) => {
          if (highlight) return;
          gl.bindTexture(gl.TEXTURE_2D,textures[i]);
          gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,start*2);
        });
        gl.enable(gl.BLEND);
        // Eye highlights blend over the opaque irises without writing depth.
        gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        model.materials.forEach(({start,count,highlight},i) => {
          if (!highlight) return;
          gl.bindTexture(gl.TEXTURE_2D,textures[i]);
          gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,start*2);
        });
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        attributes.forEach(location => gl.disableVertexAttribArray(location));
        gl.canvas.dataset.crewModel = 'v13';
        return motion;
      },
      release,
    };
  }

  return {bind};
})();
