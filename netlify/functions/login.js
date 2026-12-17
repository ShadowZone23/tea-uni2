import pkg from 'pg';
import bcrypt from 'bcrypt';

const { Pool } = pkg;

// Se conecta usando la variable de entorno secreta de Neon que configuraste en Netlify
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

export const handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Método no permitido' }) };
  }

  try {
    const { email, password } = JSON.parse(event.body);

    if (!email || !password) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Faltan datos obligatorios' }) };
    }

    // 1. Buscar el usuario en la tabla perfiles de Neon
    const query = 'SELECT * FROM perfiles WHERE email = $1';
    const result = await pool.query(query, [email]);

    if (result.rows.length === 0) {
      return { statusCode: 401, body: JSON.stringify({ error: 'Credenciales inválidas' }) };
    }

    const usuario = result.rows[0];

    // 2. Comparar la contraseña ingresada con el password_hash guardado en Neon
    const passwordValidada = await bcrypt.compare(password, usuario.password_hash);

    if (!passwordValidada) {
      return { statusCode: 401, body: JSON.stringify({ error: 'Credenciales inválidas' }) };
    }

    // 3. Login exitoso (puedes retornar los datos del rol y especialidad)
    return {
      statusCode: 200,
      body: JSON.stringify({
        mensaje: 'Inicio de sesión exitoso',
        usuario: {
          nombre: usuario.nombre,
          email: usuario.email,
          rol: usuario.rol,
          especialidad: usuario.especialidad
        }
      })
    };

  } catch (error) {
    console.error('Error en el login:', error);
    return { statusCode: 500, body: JSON.stringify({ error: 'Error interno del servidor' }) };
  }
};

