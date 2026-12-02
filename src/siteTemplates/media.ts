const photo = (file: string, label: string, alt: string) => ({ src: '/media/plantillas/' + file + '.webp', name: label + '.webp', alt });

export const photos = {
  alisioTraveler: photo('alisio-viajera', 'Alisio · Listos para salir', 'Una viajera con mochila azul verdosa, sentada sobre una valija coral y con un mapa en la mano'),
  alisioRome: photo('alisio-roma', 'Alisio · Roma', 'Los arcos de piedra del Coliseo de Roma bajo la luz de la tarde'),
  alisioLondon: photo('alisio-londres', 'Alisio · Londres', 'La torre Elizabeth del Parlamento de Londres vista desde el Támesis'),
  alisioHelsinki: photo('alisio-helsinki', 'Alisio · Helsinki', 'La catedral blanca de Helsinki y las fachadas del puerto sobre el Báltico'),
  alisioGreece: photo('alisio-grecia', 'Alisio · Santorini', 'Una viajera recorre las escalinatas blancas de Santorini frente al mar Egeo'),
  alisioPortrait: photo('alisio-retrato', 'Alisio · Relato de viaje', 'Retrato de una viajera de pelo corto a la luz del día'),
  alisioCompass: photo('alisio-brujula', 'Alisio · Brújula', 'Ilustración de una brújula de bolsillo'),
  alisioPlane: photo('alisio-avion', 'Alisio · Avión', 'Ilustración de un avión de alas verde azulado'),
  alisioKey: photo('alisio-llave', 'Alisio · Hospedaje', 'Ilustración de una llave con un llavero de hotel'),
  alisioTickets: photo('alisio-entradas', 'Alisio · Entradas', 'Ilustración de dos entradas de papel superpuestas'),
  yunqueBar: photo('yunque-barra', 'Yunque · El agarre', 'Manos con magnesio alrededor de una barra de pesas, a la altura del suelo'),
  yunqueSquat: photo('yunque-sentadilla', 'Yunque · La sentadilla', 'Una atleta entrena la sentadilla frontal con barra en el club'),
  yunqueRoom: photo('yunque-sala', 'Yunque · La sala', 'Anillas, soportes y discos de pesas en una sala de entrenamiento iluminada de costado'),
};
export type Photo = (typeof photos)[keyof typeof photos];
