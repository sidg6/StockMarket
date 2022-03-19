import React, { useEffect } from 'react';
import axios from 'axios';


const ASMList = () => {
    useEffect(async () => {
        let response = await axios.get('https://cors-anywhere.herokuapp.com/https://www.nseindia.com/api/reportASM');
        console.log('response ', response)
    },[])
    return (
        <div>
        
        </div>
    )
}

export default ASMList;
