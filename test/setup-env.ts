// Las e2e no dependen del .env (en CI no existe): AuthModule exige JWT_SECRET al
// importarse, así que se define antes de cargar cualquier prueba.
process.env.JWT_SECRET = 'secreto-solo-para-pruebas-e2e';
process.env.JWT_EXPIRES_IN_SECONDS = '3600';
